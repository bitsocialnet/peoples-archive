// Makes book lists. Nothing here touches the network or the disk; cli.ts does.
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { author, language, title } from '../catalogue/text.ts';
import { encodePack } from '../catalogue/covers.ts';
import { PART_ROWS, SCHEMA, SCHEMA_V4, encodePart, formatsOf, needsV4, readManifest, validBook } from '../catalogue/format.ts';
import type { Book, Format, Kind, Manifest, Pack, Part } from '../catalogue/format.ts';
import { fileOf } from '../src/lib/torrent.ts';
import type { Torrent } from '../src/lib/torrent.ts';
import { DETAILS, itemsIn } from './files.ts';
import type { Details } from './files.ts';
import { MAX_POST, POST, agree, manifestOf, readPost } from './post.ts';

const digest = (data: Uint8Array | string) => createHash('sha256').update(data).digest('hex');

export type Value = number | string | Uint8Array | Value[] | { [key: string]: Value };
export function bencode(value: Value): Buffer {
  if (typeof value === 'number') return Buffer.from(`i${value}e`);
  if (typeof value === 'string') return bencode(Buffer.from(value));
  if (value instanceof Uint8Array) return Buffer.concat([Buffer.from(value.length + ':'), value]);
  if (Array.isArray(value)) return Buffer.concat([Buffer.from('l'), ...value.map(bencode), Buffer.from('e')]);
  const keys = Object.keys(value).sort();
  return Buffer.concat([Buffer.from('d'), ...keys.flatMap((key) => [bencode(key), bencode(value[key])]), Buffer.from('e')]);
}

// A torrent of some files, which arrive in order as `blocks`.
export async function torrentOf(name: string, files: { path: string; bytes: number }[], blocks: AsyncIterable<Uint8Array>, trackers: readonly string[]): Promise<Buffer> {
  const total = files.reduce((n, f) => n + f.bytes, 0);
  let pieceLength = 64 * 1024;
  while (total / pieceLength > 1500 && pieceLength < 16 * 1024 * 1024) pieceLength *= 2;
  const pieces: Buffer[] = [];
  let hash = createHash('sha1');
  let held = 0;
  let seen = 0;
  const finish = () => {
    pieces.push(hash.digest());
    hash = createHash('sha1');
    held = 0;
  };
  for await (const block of blocks) {
    seen += block.length;
    for (let at = 0; at < block.length;) {
      const end = Math.min(block.length, at + pieceLength - held);
      hash.update(block.subarray(at, end));
      held += end - at;
      at = end;
      if (held === pieceLength) finish();
    }
  }
  if (held) finish();
  if (seen !== total) throw Error('A file changed while it was read. Try again.');
  const info = { name, 'piece length': pieceLength, pieces: Buffer.concat(pieces), files: files.map((f) => ({ length: f.bytes, path: f.path.split('/') })) };
  return bencode({ info, 'announce-list': trackers.map((t) => [t]) });
}

// One row per line, with quotes where a value holds a comma or a line break.
export function readCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [[]];
  for (const [, quoted, plain, end] of text.replace(/^\uFEFF/, '').matchAll(/(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r?\n|$)/g)) {
    rows[rows.length - 1].push(quoted?.replaceAll('""', '"') ?? plain.trim());
    if (end !== ',') rows.push([]);
  }
  const [names = [], ...values] = rows.filter((row) => row.some(Boolean));
  return values.map((row) => Object.fromEntries(names.map((name, i) => [name.trim().toLowerCase(), row[i] ?? ''])));
}
export function writeCsv(rows: readonly Details[]): string {
  const cell = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);
  return [DETAILS.join(','), ...rows.map((row) => DETAILS.map((name) => cell(row[name])).join(','))].join('\n') + '\n';
}

type Field = string | number | (string | number)[];
export type ArchiveItem = Partial<
  Record<'title' | 'creator' | 'volume' | 'year' | 'date' | 'language' | 'access-restricted-item' | 'mediatype' | 'collection' | 'licenseurl', Field>
>;
const mediatypes: Record<string, Kind> = { texts: 'book', audio: 'music', etree: 'music', movies: 'film', image: 'image', software: 'software' };
// Collections of articles, which the archive counts as texts.
const isPaper = (collections: readonly string[]) => collections.some((c) => /^(?:jstor_|arxiv|pubmed)/.test(c));
// One work at archive.org, with the formats that its torrent really holds.
export function archiveBook(torrent: Torrent, item: ArchiveItem): Book {
  const all = (v: Field | undefined) => [v ?? ''].flat().map(String);
  const first = (v: Field | undefined) => all(v)[0];
  const known = mediatypes[first(item.mediatype) || 'texts'];
  if (!known) throw Error('The app doesn’t know this kind of item.');
  const kind = known === 'book' && isPaper(all(item.collection)) ? 'paper' : known;
  // The archive adds smaller copies of its own, which end like this.
  const works = itemsIn(torrent.files.filter((f) => !/_(?:\d+kb|vbr|thumb|itemimage|spectrogram)\.\w+$/i.test(f.path) && !f.path.includes('.thumbs/'))).items.filter(
    (i) => i.kind === kind,
  );
  if ((kind === 'music' || kind === 'image') && works.length > 1) throw Error('It holds several works. Add its .torrent file, so that each one is listed.');
  const has = (format: Format) => {
    try {
      return !!fileOf(torrent, { id: torrent.name, btih: torrent.btih }, format);
    } catch {
      return false;
    }
  };
  const formats = formatsOf[kind].filter(has);
  const book: Book = {
    id: torrent.name,
    title: title(item.title),
    author: author(item.creator),
    volume: first(item.volume).trim().slice(0, 40).trim(),
    year: Number(/\d{4}/.exec(first(item.year ?? item.date))?.[0] ?? 0),
    language: language(item.language),
    btih: torrent.btih,
    formats,
    ...(kind !== 'book' && { kind }),
  };
  if (!validBook(book)) throw Error(formats.length ? 'Its record has no title, or a date that can’t be right.' : 'It has none of the formats that the app knows.');
  return book;
}

export type Packed = { sha256: string; data: Uint8Array };
const PER_PACK = 60;
// Covers in the order of the books, starting with the first one.
export function packsOf(covers: readonly (Uint8Array | undefined)[]): { packs: Pack[]; files: Packed[] } {
  const packs: Pack[] = [];
  const files: Packed[] = [];
  for (let i = 0; i < covers.length; i += PER_PACK) {
    const some = covers.slice(i, i + PER_PACK);
    if (!some.some((c) => c?.length)) continue;
    const data = encodePack(some);
    const sha256 = digest(data);
    packs.push({ sha256, bytes: data.length, first: i + 1, count: some.length });
    files.push({ sha256, data });
  }
  return { packs, files };
}

export type Made = { manifest: string; parts: { sha256: string; data: Buffer }[]; covers: Packed[] };
export function listOf(
  books: readonly Book[],
  { name, about, created, withdrawn }: Pick<Manifest, 'name' | 'about' | 'created' | 'withdrawn'>,
  covers: readonly (Uint8Array | undefined)[] = [],
): Made {
  const parts: (Part & { data: Buffer })[] = [];
  for (let i = 0; i < books.length; i += PART_ROWS) {
    const rows = books.slice(i, i + PART_ROWS);
    const data = gzipSync(encodePart(rows), { level: 9 });
    parts.push({ sha256: digest(data), bytes: data.length, count: rows.length, data });
  }
  const listed = parts.map(({ sha256, bytes, count }) => ({ sha256, bytes, count }));
  const { packs, files } = packsOf(covers);
  const manifest = JSON.stringify({
    schema: needsV4(books) ? SCHEMA_V4 : SCHEMA,
    name,
    about,
    created,
    rights: null,
    count: books.length,
    parts: listed,
    covers: packs,
    withdrawn,
  } satisfies Manifest);
  readManifest(manifest);
  return { manifest, parts, covers: files };
}

// The text of the post. A list that fits goes into it whole, without covers, and then needs no other place.
export async function postOf({ manifest, parts }: Pick<Made, 'manifest' | 'parts'>, at: readonly string[]): Promise<string | undefined> {
  const { name, about, created, count, withdrawn } = readManifest(manifest);
  const start = { schema: POST, name, about, created, count };
  if (at.length) {
    const post = JSON.stringify({ ...start, sha256: digest(manifest), bytes: Buffer.byteLength(manifest), at });
    agree(readPost(post), manifest);
    return post;
  }
  const [only, ...more] = parts;
  const post = JSON.stringify({ ...start, list: only.data.toString('base64') });
  if (more.length || withdrawn.length || post.length > MAX_POST) return undefined;
  const short = readPost(post);
  if (short.list !== undefined) agree(short, await manifestOf(short));
  return post;
}
