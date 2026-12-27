// Splits large catalogues into independently verifiable shards, plus a small
// collection manifest so readers and indexers can pick only what they want.
import { createHash } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { PART_ROWS, SCHEMA, SCHEMA_V4, encodePart, needsV4, readManifest } from './format.ts';
import type { Book, Manifest, Part, Rights } from './format.ts';

const COLLECTION_SCHEMA = 'peoples-archive/collection/1';
export type ShardStrategy = 'none' | 'size' | 'language' | 'year';

type ShardEntry = {
  id: string;
  name: string;
  about: string;
  count: number;
  bytes: number;
  sha256: string;
  // Relative folder name (e.g. "eng/") containing manifest.json and <sha256>.part.
  folder: string;
};

export type CollectionManifest = {
  schema: typeof COLLECTION_SCHEMA;
  name: string;
  about: string;
  created: string;
  rights: Rights | null;
  strategy: Exclude<ShardStrategy, 'none'>;
  total: number;
  shards: ShardEntry[];
};

export type BuiltCatalogue = {
  manifest: string;
  sha256: string;
  bytes: number;
  count: number;
  parts: { sha256: string; data: Buffer }[];
};

const digest = (data: Uint8Array | string) => createHash('sha256').update(data).digest('hex');
const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'other';

export function buildCatalogue(
  books: readonly Book[],
  options: { name: string; about: string; created: string; rights: Rights | null; withdrawn?: string[] },
): BuiltCatalogue {
  if (!books.length) throw Error('Cannot build an empty catalogue.');
  const parts: (Part & { data: Buffer })[] = [];
  for (let i = 0; i < books.length; i += PART_ROWS) {
    const rows = books.slice(i, i + PART_ROWS);
    const data = gzipSync(encodePart(rows), { level: 9 });
    data[9] = 255; // Deterministic OS byte in gzip header.
    parts.push({ sha256: digest(data), bytes: data.length, count: rows.length, data });
  }
  const manifestObj: Manifest = {
    schema: needsV4(books) ? SCHEMA_V4 : SCHEMA,
    name: options.name.slice(0, 60),
    about: options.about.slice(0, 300),
    created: options.created,
    rights: options.rights,
    count: books.length,
    parts: parts.map(({ sha256, bytes, count }) => ({ sha256, bytes, count })),
    covers: [],
    withdrawn: options.withdrawn ?? [],
  };
  const manifest = JSON.stringify(manifestObj);
  readManifest(manifest);
  const bytes = parts.reduce((n, p) => n + p.data.length, 0) + Buffer.byteLength(manifest);
  return {
    manifest,
    sha256: digest(manifest),
    bytes,
    count: books.length,
    parts: parts.map(({ sha256, data }) => ({ sha256, data })),
  };
}

export function writeCatalogue(outDir: string, built: BuiltCatalogue, partExt: '.part' | '.json.gz' = '.part'): void {
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  for (const { sha256, data } of built.parts) writeFileSync(join(outDir, sha256 + partExt), data);
  writeFileSync(join(outDir, 'manifest.json'), built.manifest);
}

function yearBucket(year: number): { id: string; label: string } {
  if (!year) return { id: 'undated', label: 'Undated' };
  if (year < 1900) return { id: 'pre-1900', label: 'Before 1900' };
  if (year < 2000) {
    const decade = Math.floor(year / 10) * 10;
    return { id: `${decade}s`, label: `${decade}–${decade + 9}` };
  }
  const span = Math.floor(year / 5) * 5;
  return { id: `${span}-${span + 4}`, label: `${span}–${span + 4}` };
}

function partitionBooks(books: readonly Book[], strategy: Exclude<ShardStrategy, 'none'>, maxPerShard = 100_000): { id: string; label: string; books: Book[] }[] {
  const limit = Math.max(1, Math.min(maxPerShard, PART_ROWS * 512));
  const grouped = new Map<string, { label: string; books: Book[] }>();
  if (strategy === 'size') {
    const out: { id: string; label: string; books: Book[] }[] = [];
    for (let i = 0; i < books.length; i += limit) {
      const index = out.length + 1;
      out.push({ id: `part-${String(index).padStart(3, '0')}`, label: `Shard ${index}`, books: books.slice(i, i + limit) });
    }
    return out;
  }
  for (const row of books) {
    const bucket = strategy === 'language' ? { id: row.language || 'other', label: row.language ? row.language.toUpperCase() : 'Other languages' } : yearBucket(row.year);
    const entry = grouped.get(bucket.id) ?? { label: bucket.label, books: [] };
    entry.books.push(row);
    grouped.set(bucket.id, entry);
  }
  const out: { id: string; label: string; books: Book[] }[] = [];
  for (const [id, { label, books: items }] of [...grouped].sort((a, b) => b[1].books.length - a[1].books.length || (a[0] < b[0] ? -1 : 1))) {
    if (items.length <= limit) out.push({ id: slug(id), label, books: items });
    else {
      for (let i = 0; i < items.length; i += limit) {
        const chunk = Math.floor(i / limit) + 1;
        out.push({ id: `${slug(id)}-${chunk}`, label: `${label} (${chunk})`, books: items.slice(i, i + limit) });
      }
    }
  }
  return out;
}

export function writeShardedCollection(
  outDir: string,
  books: readonly Book[],
  options: { name: string; about: string; created: string; rights: Rights | null; strategy: Exclude<ShardStrategy, 'none'>; maxPerShard?: number },
): CollectionManifest {
  const groups = partitionBooks(books, options.strategy, options.maxPerShard);
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  const shards: ShardEntry[] = [];
  for (const group of groups) {
    const shardName = `${options.name} · ${group.label}`.slice(0, 60);
    const built = buildCatalogue(group.books, {
      name: shardName,
      about: options.about,
      created: options.created,
      rights: options.rights,
    });
    const folder = group.id + '/';
    writeCatalogue(join(outDir, group.id), built, '.part');
    shards.push({
      id: group.id,
      name: shardName,
      about: options.about.slice(0, 300),
      count: built.count,
      bytes: built.bytes,
      sha256: built.sha256,
      folder,
    });
  }
  const collection: CollectionManifest = {
    schema: COLLECTION_SCHEMA,
    name: options.name.slice(0, 60),
    about: options.about.slice(0, 300),
    created: options.created,
    rights: options.rights,
    strategy: options.strategy,
    total: books.length,
    shards,
  };
  writeFileSync(join(outDir, 'collection.json'), JSON.stringify(collection, null, 2));
  return collection;
}

export function readCollection(text: string): CollectionManifest {
  const parsed = JSON.parse(text) as Partial<CollectionManifest>;
  if (
    parsed.schema !== COLLECTION_SCHEMA ||
    typeof parsed.name !== 'string' ||
    !parsed.name.trim() ||
    typeof parsed.created !== 'string' ||
    !Array.isArray(parsed.shards) ||
    !parsed.shards.length
  )
    throw Error('Invalid sharded collection manifest.');
  return parsed as CollectionManifest;
}
