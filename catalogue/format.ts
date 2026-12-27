// The peoples-archive/catalogue/2 format, for lists of millions of books.
//
// A small manifest names a series of parts by SHA-256. Each part is a
// gzip-compressed JSON object with one array per column and up to 20,000 books,
// most used first. A reader can search the first part while the rest arrive,
// can fetch any part from anyone, and keeps parts that a new revision reuses.
//
// Node and browsers can both read it. Nothing here touches the network.
export const SCHEMA = 'peoples-archive/catalogue/2';
export const PART_ROWS = 20_000;
const MAX_PARTS = 512;
// The most text one part may unpack to.
export const MAX_PART_TEXT = 32 * 1024 * 1024;
// Printing with movable type starts here. Earlier years are placeholders,
// other calendars or the date of a text rather than of the book.
const FIRST_YEAR = 1450;
const MAX_PART_BYTES = 8 * 1024 * 1024;
const COLUMNS = ['id', 'title', 'author', 'volume', 'year', 'language', 'btih'] as const;

export type Book = { id: string; title: string; author: string; volume: string; year: number; language: string; btih: string };
export type Part = { sha256: string; bytes: number; count: number };
export type Rights = { basis: string; country: string; publishedUpTo: number };
export type Manifest = {
  schema: typeof SCHEMA;
  name: string;
  source: 'archive.org';
  created: string;
  rights: Rights;
  count: number;
  parts: Part[];
  withdrawn: string[];
};
type Unchecked<T> = { [K in keyof T]?: unknown };

const isItem = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(v) && !v.includes('..');
export const isBtih = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{40}$/.test(v);
const isDigest = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const isText = (v: unknown, max: number, min = 1): v is string =>
  typeof v === 'string' && v.length >= min && v.length <= max && v.trim() === v && !/[\p{Cc}\p{Cs}]/u.test(v);
const isInt = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max;
const only = <K extends string>(value: unknown, keys: readonly K[]): value is Record<K, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
function check(ok: boolean, what: string): asserts ok {
  if (!ok) throw Error('Invalid catalogue: ' + what);
}

export const fromHex = (hex: string): Uint8Array<ArrayBuffer> => Uint8Array.from(hex.match(/../g) ?? [], (b) => parseInt(b, 16));
export const toHex = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
// Infohashes do not compress, so store the 20 bytes as base64url and not hex.
const pack = (hex: string) =>
  btoa(String.fromCharCode(...fromHex(hex)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace('=', '');
const unpack = (text: string) => toHex(Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0)));

export function validBook(b: Unchecked<Book>): b is Book {
  return (
    isItem(b.id) &&
    isText(b.title, 300) &&
    isText(b.author, 200, 0) &&
    isText(b.volume, 40, 0) &&
    isInt(b.year, FIRST_YEAR, 9999) &&
    typeof b.language === 'string' &&
    /^[a-z]{0,3}$/.test(b.language) &&
    isBtih(b.btih)
  );
}

export function encodePart(books: readonly Book[]): string {
  check(books.length > 0 && books.length <= PART_ROWS && books.every(validBook), 'book');
  return JSON.stringify(Object.fromEntries(COLUMNS.map((key) => [key, books.map((b) => (key === 'btih' ? pack(b.btih) : b[key]))])));
}

// `text` must already match the digest in the manifest.
export function decodePart(text: string, count: number): Book[] {
  const data: unknown = JSON.parse(text);
  check(only(data, COLUMNS), 'columns');
  const columns = {} as Record<(typeof COLUMNS)[number], unknown[]>;
  for (const key of COLUMNS) {
    const column = data[key];
    check(Array.isArray(column) && column.length === count, 'row count');
    columns[key] = column;
  }
  return columns.id.map((_, i) => {
    const row: Unchecked<Book> = {};
    for (const key of COLUMNS) row[key] = columns[key][i];
    check(typeof row.btih === 'string' && /^[\w-]{27}$/.test(row.btih), 'torrent ID');
    row.btih = unpack(row.btih);
    check(validBook(row), 'book');
    return row;
  });
}

export function readManifest(text: string): Manifest {
  check(typeof text === 'string' && text.length <= 192 * 1024, 'size');
  const m: unknown = JSON.parse(text);
  check(only(m, ['schema', 'name', 'source', 'created', 'rights', 'count', 'parts', 'withdrawn']), 'fields');
  const { schema, name, source, created, rights, count, parts, withdrawn } = m;
  check(schema === SCHEMA, 'schema');
  check(isText(name, 60) && source === 'archive.org', 'source');
  check(typeof created === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(created), 'date');
  check(only(rights, ['basis', 'country', 'publishedUpTo']), 'rights');
  const { basis, country, publishedUpTo } = rights;
  check(isText(basis, 300) && typeof country === 'string' && /^[A-Z]{2}$/.test(country) && isInt(publishedUpTo, 1000, 9999), 'rights');
  check(Array.isArray(parts) && parts.length > 0 && parts.length <= MAX_PARTS, 'parts');
  const listed = parts.map((p: unknown): Part => {
    check(only(p, ['sha256', 'bytes', 'count']), 'part');
    const { sha256, bytes, count } = p;
    check(isDigest(sha256) && isInt(bytes, 1, MAX_PART_BYTES) && isInt(count, 1, PART_ROWS), 'part');
    return { sha256, bytes, count };
  });
  check(new Set(listed.map((p) => p.sha256)).size === listed.length, 'repeated part');
  check(isInt(count, 1, Number.MAX_SAFE_INTEGER) && count === listed.reduce((n, p) => n + p.count, 0), 'total');
  // Books the publisher has taken back. A reader hides them even if an older
  // revision, or another part of this one, still lists them.
  check(Array.isArray(withdrawn) && withdrawn.length <= 2000 && withdrawn.every(isBtih), 'withdrawn');
  return { schema, name, source, created, rights: { basis, country, publishedUpTo }, count, parts: listed, withdrawn };
}
