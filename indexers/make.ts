// Makes book lists. Nothing here touches the network or the disk; cli.ts does.
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { author, language, title } from '../catalogue/build.ts';
import { encodePack } from '../catalogue/covers.ts';
import { PART_ROWS, SCHEMA, SCHEMA_V4, encodePart, endings, formatNames, isListedFile, needsV4, readManifest, validBook } from '../catalogue/format.ts';
import type { Book, Format, ListedFile, Manifest, Pack, Part } from '../catalogue/format.ts';
import { fileOf, pathIn } from '../src/lib/torrent.ts';
import type { Torrent } from '../src/lib/torrent.ts';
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
const DETAILS = ['file', 'title', 'author', 'year', 'language', 'volume'] as const;
export type Details = Record<(typeof DETAILS)[number], string>;
export function writeCsv(rows: readonly Details[]): string {
  const cell = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);
  return [DETAILS.join(','), ...rows.map((row) => DETAILS.map((name) => cell(row[name])).join(','))].join('\n') + '\n';
}

// "Jane Austen - Emma (1816).epub" says who, what and when. Other names become the title.
export function guess(file: string): Details {
  const name = (file.split('/').at(-1) ?? file).replaceAll('_', ' ');
  const [, before, year = ''] = /^(.*?)\s*[([](1[4-9]\d\d|20\d\d)[)\]]\s*$/.exec(name) ?? [undefined, name];
  const [by, ...rest] = before.split(/\s+[-–—]\s+/);
  return { file, title: rest.join(' - ') || by, author: rest.length ? by : '', year, language: '', volume: '' };
}

const formatOf = (path: string): Format | undefined =>
  formatNames.find((f) => f !== 'daisy' && path.toLowerCase().endsWith(endings[f])) ?? (path.toLowerCase().endsWith('_daisy.zip') ? 'daisy' : undefined);
export type Kept = { books: Book[]; details: Details[]; skipped: string[] };
// The books in a torrent that archive.org did not make. Files that differ only
// in their ending are one book in several formats.
export function booksIn(torrent: Torrent, known: ReadonlyMap<string, Details>): Kept {
  const { btih, files } = torrent;
  const editions = new Map<string, ListedFile[]>();
  const skipped: string[] = [];
  for (const file of files) {
    const path = pathIn(torrent, file);
    const format = formatOf(path);
    if (!format) continue;
    const listed = { format, path, bytes: file.bytes };
    const stem = path.slice(0, -endings[format].length);
    const others = editions.get(stem) ?? [];
    if (!isListedFile(listed) || others.some((f) => f.format === format)) skipped.push(path);
    else editions.set(stem, [...others, listed]);
  }
  const books: Book[] = [];
  const details: Details[] = [];
  for (const [stem, listed] of [...editions].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const said = known.get(stem) ?? guess(stem);
    listed.sort((a, b) => formatNames.indexOf(a.format) - formatNames.indexOf(b.format));
    const book: Book = {
      id: editions.size > 1 ? `${btih}.${books.length + 1}` : btih,
      title: title(said.title),
      // The reader sees the name as the publisher wrote it.
      author: said.author.normalize('NFC').trim().slice(0, 200),
      volume: said.volume.trim().slice(0, 40),
      year: Number(said.year) || 0,
      language: language(said.language),
      btih,
      formats: listed.map((f) => f.format),
      files: listed,
    };
    details.push(said);
    if (validBook(book)) books.push(book);
    else skipped.push(stem);
  }
  return { books, details, skipped };
}

type Field = string | number | (string | number)[];
export type ArchiveItem = Partial<Record<'title' | 'creator' | 'volume' | 'year' | 'date' | 'language' | 'access-restricted-item', Field>>;
// A scanned book at archive.org, with the formats that its torrent really holds.
export function archiveBook(torrent: Torrent, item: ArchiveItem): Book {
  const has = (format: Format) => {
    try {
      return !!fileOf(torrent, { id: torrent.name, btih: torrent.btih }, format);
    } catch {
      return false;
    }
  };
  const first = (v: Field | undefined) => String([v ?? ''].flat()[0]);
  const formats = formatNames.filter(has);
  const book: Book = {
    id: torrent.name,
    title: title(item.title),
    author: author(item.creator),
    volume: first(item.volume).trim().slice(0, 40),
    year: Number(/\d{4}/.exec(first(item.year ?? item.date))?.[0] ?? 0),
    language: language(item.language),
    btih: torrent.btih,
    formats,
  };
  if (!validBook(book)) throw Error(formats.length ? 'Its record has no title, or a date that can’t be right.' : 'It has none of the formats that the app knows.');
  return book;
}

// The name that a book's files share. A picture with the same name is its cover.
export const stemOf = ({ format, path }: ListedFile): string => path.slice(0, -endings[format].length);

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
