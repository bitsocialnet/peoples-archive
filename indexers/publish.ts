// Browser- and Node-compatible catalogue builder, mirror exporter, and
// Bitsocial post composer for publishing or taking over an indexer.
import { encodePack } from '../catalogue/covers.ts';
import { MAX_PART_TEXT, PART_ROWS, SCHEMA, SCHEMA_V4, encodePart, needsV4, readManifest } from '../catalogue/format.ts';
import type { Book, Manifest, Pack, Part, Rights } from '../catalogue/format.ts';
import { MAX_POST, POST, agree, isPlace, manifestOf, readPost, sha256, toBase64 } from './post.ts';

type Bytes = Uint8Array<ArrayBuffer>;

type BuiltPart = Part & { data: Bytes };
type BuiltCover = Pack & { data: Bytes };
export type BuiltList = {
  manifest: string;
  manifestSha256: string;
  manifestBytes: number;
  parts: BuiltPart[];
  covers: BuiltCover[];
};

const encoder = new TextEncoder();

async function gzipBytes(input: Uint8Array): Promise<Bytes> {
  const stream = new Blob([input as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new CompressionStream('gzip'));
  const raw = new Uint8Array(await new Response(stream).arrayBuffer());
  // Normalize gzip OS header byte for deterministic digests across platforms.
  if (raw.length > 9) raw[9] = 255;
  return raw;
}

// A part as text again. It stops at the size that a part may have.
export async function unpackPart(data: Bytes): Promise<string> {
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const decoder = new TextDecoder();
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    text += decoder.decode(value, { stream: true });
    if (text.length > MAX_PART_TEXT) throw Error('format');
  }
}

const PER_PACK = 60;
async function buildCoverPacks(covers: readonly (Uint8Array | undefined)[]): Promise<BuiltCover[]> {
  const out: BuiltCover[] = [];
  for (let i = 0; i < covers.length; i += PER_PACK) {
    const slice = covers.slice(i, i + PER_PACK);
    if (!slice.some((c) => c?.length)) continue;
    const raw = encodePack(slice);
    const data = new Uint8Array(raw.byteLength);
    data.set(raw);
    out.push({ sha256: await sha256(data), bytes: data.length, first: i + 1, count: slice.length, data });
  }
  return out;
}

export async function buildList(
  books: readonly Book[],
  options: { name: string; about: string; created?: string; rights?: Rights | null; withdrawn?: string[] },
  covers: readonly (Uint8Array | undefined)[] = [],
): Promise<BuiltList> {
  if (!books.length) throw Error('empty');
  const created = options.created ?? new Date().toISOString().slice(0, 10);
  const parts: BuiltPart[] = [];
  for (let i = 0; i < books.length; i += PART_ROWS) {
    const rows = books.slice(i, i + PART_ROWS);
    const data = await gzipBytes(encoder.encode(encodePart(rows)));
    parts.push({ sha256: await sha256(data), bytes: data.length, count: rows.length, data });
  }
  const coverPacks = await buildCoverPacks(covers);
  const manifestObj: Manifest = {
    schema: needsV4(books) ? SCHEMA_V4 : SCHEMA,
    name: options.name.trim().slice(0, 60),
    about: options.about.trim().slice(0, 300),
    created,
    rights: options.rights ?? null,
    count: books.length,
    parts: parts.map(({ sha256: d, bytes, count }) => ({ sha256: d, bytes, count })),
    covers: coverPacks.map(({ sha256: d, bytes, first, count }) => ({ sha256: d, bytes, first, count })),
    withdrawn: options.withdrawn ?? [],
  };
  const manifest = JSON.stringify(manifestObj);
  readManifest(manifest);
  const manifestBytes = encoder.encode(manifest);
  return {
    manifest,
    manifestSha256: await sha256(manifestBytes),
    manifestBytes: manifestBytes.length,
    parts,
    covers: coverPacks,
  };
}

// Re-package an already-verified catalogue under updated metadata while keeping
// identical part SHA-256 digests so readers reuse their local part cache.
export async function rebuildFromParts(
  baseManifest: Manifest,
  parts: readonly { sha256: string; bytes: number; count: number; data: Bytes; cid?: string }[],
  covers: readonly { sha256: string; bytes: number; first: number; count: number; data: Bytes }[],
  overrides: { name?: string; about?: string; created?: string } = {},
): Promise<BuiltList> {
  const manifestObj: Manifest = {
    ...baseManifest,
    name: (overrides.name ?? baseManifest.name).trim().slice(0, 60),
    about: (overrides.about ?? baseManifest.about).trim().slice(0, 300),
    created: overrides.created ?? new Date().toISOString().slice(0, 10),
    parts: parts.map(({ sha256: d, bytes, count, cid }) => ({ sha256: d, bytes, count, ...(cid && { cid }) })),
    covers: covers.map(({ sha256: d, bytes, first, count }) => ({ sha256: d, bytes, first, count })),
  };
  const manifest = JSON.stringify(manifestObj);
  readManifest(manifest);
  const manifestBytes = encoder.encode(manifest);
  return {
    manifest,
    manifestSha256: await sha256(manifestBytes),
    manifestBytes: manifestBytes.length,
    parts: parts.map((p) => ({ ...p })),
    covers: covers.map((c) => ({ ...c })),
  };
}

// Pin parts (base64 text, matching indexers/post.ts getPart) and the manifest to IPFS.
export async function pinListToIpfs(built: BuiltList, addText: (text: string) => Promise<string>): Promise<{ built: BuiltList; manifestCid: string }> {
  const parsed = readManifest(built.manifest);
  const pinnedParts: BuiltPart[] = [];
  for (const part of built.parts) {
    const cid = part.cid ?? (await addText(toBase64(part.data)));
    pinnedParts.push({ ...part, cid });
  }
  const nextManifestObj: Manifest = {
    ...parsed,
    parts: pinnedParts.map(({ sha256: d, bytes, count, cid }) => ({ sha256: d, bytes, count, ...(cid && { cid }) })),
  };
  const manifest = JSON.stringify(nextManifestObj);
  readManifest(manifest);
  const manifestCid = await addText(manifest);
  const manifestBytes = encoder.encode(manifest);
  return {
    manifestCid,
    built: {
      manifest,
      manifestSha256: await sha256(manifestBytes),
      manifestBytes: manifestBytes.length,
      parts: pinnedParts,
      covers: built.covers,
    },
  };
}

export async function composePost(built: BuiltList, at: readonly string[]): Promise<string | undefined> {
  const { name, about, created, count, withdrawn } = readManifest(built.manifest);
  const places = [...new Set(at.map((p) => p.trim()).filter(Boolean))];
  if (places.some((p) => !isPlace(p))) throw Error('place');
  const start = { schema: POST, name, about, created, count };
  if (places.length) {
    const post = JSON.stringify({ ...start, sha256: built.manifestSha256, bytes: built.manifestBytes, at: places });
    agree(readPost(post), built.manifest);
    return post;
  }
  const [only, ...more] = built.parts;
  if (!only || more.length || withdrawn.length) return undefined;
  const post = JSON.stringify({ ...start, list: toBase64(only.data) });
  if (post.length > MAX_POST) return undefined;
  const short = readPost(post);
  if (short.list !== undefined) agree(short, await manifestOf(short));
  return post;
}

export function mirrorGuide(manifest: Manifest, original?: { community: string; author: string; post: string }): string {
  const lines = [
    `People's Archive catalogue mirror — ${manifest.name}`,
    '',
    `Books: ${manifest.count.toLocaleString('en')}`,
    `Parts: ${manifest.parts.length}`,
    `Created: ${manifest.created}`,
    `Schema: ${manifest.schema}`,
    ...(original ? [`Original community: ${original.community}`, `Original publisher key: ${original.author}`, `Original post: ${original.post}`] : []),
    '',
    'How to host this mirror:',
    '1. Upload every file in this folder (manifest.json, *.part, and any *.covers)',
    '   to any HTTPS host that sends "access-control-allow-origin: *" (for example GitHub Pages).',
    '2. To continue this indexer under your own key, either:',
    '   - Click "Continue list" inside People’s Archive and enter your mirror URL, or',
    '   - Run: corepack yarn indexer post <this-folder> --to <community> --at https://your-host/path/',
    '',
    'Every file is verified by SHA-256 against the signed Bitsocial post, so mirrors cannot alter any book.',
    '',
  ];
  return lines.join('\n');
}

export function mirrorFiles(built: BuiltList, original?: { community: string; author: string; post: string }): { path: string; data: Bytes }[] {
  const manifest = readManifest(built.manifest);
  return [
    { path: 'manifest.json', data: encoder.encode(built.manifest) as Bytes },
    ...built.parts.map((p) => ({ path: `${p.sha256}.part`, data: p.data })),
    ...built.covers.map((c) => ({ path: `${c.sha256}.covers`, data: c.data })),
    { path: 'how-to-mirror.txt', data: encoder.encode(mirrorGuide(manifest, original)) as Bytes },
  ];
}
