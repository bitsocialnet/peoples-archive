// Browser- and Node-safe parser for sharded collection manifests (`peoples-archive/collection/1`).
import type { Rights } from './format.ts';

export const COLLECTION_SCHEMA = 'peoples-archive/collection/1';
export type ShardStrategy = 'none' | 'size' | 'language' | 'year';

export type ShardEntry = {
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

export const MAX_COLLECTION = 2 * 1024 * 1024;
const isDigest = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const isSafeFolder = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9][a-z0-9_-]{0,59}\/$/.test(v);
const isPosInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 1;

export function readCollection(text: string): CollectionManifest {
  if (text.length > MAX_COLLECTION) throw Error('Collection manifest is too large.');
  const parsed = JSON.parse(text) as Partial<CollectionManifest>;
  if (
    parsed.schema !== COLLECTION_SCHEMA ||
    typeof parsed.name !== 'string' ||
    !parsed.name.trim() ||
    typeof parsed.created !== 'string' ||
    !Array.isArray(parsed.shards) ||
    !parsed.shards.length ||
    parsed.shards.length > 512
  )
    throw Error('Invalid sharded collection manifest.');
  const shards: ShardEntry[] = [];
  const seen = new Set<string>();
  for (const raw of parsed.shards) {
    if (
      !raw ||
      typeof raw !== 'object' ||
      typeof raw.id !== 'string' ||
      typeof raw.name !== 'string' ||
      !raw.name.trim() ||
      !isSafeFolder(raw.folder) ||
      !isDigest(raw.sha256) ||
      !isPosInt(raw.count) ||
      !isPosInt(raw.bytes)
    )
      throw Error('Invalid shard entry in collection manifest.');
    if (seen.has(raw.folder)) throw Error('Duplicate shard folder in collection manifest.');
    seen.add(raw.folder);
    shards.push({
      id: raw.id.slice(0, 60),
      name: raw.name.trim().slice(0, 60),
      about: typeof raw.about === 'string' ? raw.about.trim().slice(0, 300) : '',
      count: raw.count,
      bytes: raw.bytes,
      sha256: raw.sha256,
      folder: raw.folder,
    });
  }
  return {
    schema: COLLECTION_SCHEMA,
    name: parsed.name.trim().slice(0, 60),
    about: typeof parsed.about === 'string' ? parsed.about.trim().slice(0, 300) : '',
    created: parsed.created,
    rights: parsed.rights ?? null,
    strategy: parsed.strategy === 'size' || parsed.strategy === 'language' || parsed.strategy === 'year' ? parsed.strategy : 'size',
    total: typeof parsed.total === 'number' && Number.isSafeInteger(parsed.total) ? parsed.total : shards.reduce((n, s) => n + s.count, 0),
    shards,
  };
}
