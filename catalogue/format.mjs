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
export const MAX_PARTS = 512;
// Printing with movable type starts here. Earlier years are placeholders,
// other calendars or the date of a text rather than of the book.
export const FIRST_YEAR = 1450;
const MAX_PART_BYTES = 8 * 1024 * 1024;
const COLUMNS = ['id', 'title', 'author', 'volume', 'year', 'language', 'btih'];

export const isItem = (v) =>
  typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(v) && !v.includes('..');
export const isBtih = (v) => typeof v === 'string' && /^[a-f0-9]{40}$/.test(v);
const isDigest = (v) => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const isText = (v, max, min = 1) =>
  typeof v === 'string' && v.length >= min && v.length <= max && v.trim() === v && !/[\p{Cc}\p{Cs}]/u.test(v);
const isInt = (v, min, max) => Number.isSafeInteger(v) && v >= min && v <= max;
const only = (value, keys) =>
  value !== null &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  Object.keys(value).length === keys.length &&
  keys.every((key) => Object.hasOwn(value, key));
function check(ok, what) {
  if (!ok) throw Error('Invalid catalogue: ' + what);
}

// Infohashes do not compress, so store the 20 bytes as base64url and not hex.
const pack = (hex) =>
  btoa(String.fromCharCode(...hex.match(/../g).map((b) => parseInt(b, 16))))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace('=', '');
const unpack = (text) =>
  Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) =>
    c.charCodeAt(0).toString(16).padStart(2, '0'),
  ).join('');

export function validBook(b) {
  return (
    isItem(b.id) &&
    isText(b.title, 300) &&
    isText(b.author, 200, 0) &&
    isText(b.volume, 40, 0) &&
    isInt(b.year, FIRST_YEAR, 9999) &&
    /^[a-z]{0,3}$/.test(b.language) &&
    isBtih(b.btih)
  );
}

export function encodePart(books) {
  check(books.length > 0 && books.length <= PART_ROWS && books.every(validBook), 'book');
  return JSON.stringify(
    Object.fromEntries(
      COLUMNS.map((key) => [key, books.map((b) => (key === 'btih' ? pack(b.btih) : b[key]))]),
    ),
  );
}

// `text` must already match the digest in the manifest.
export function decodePart(text, count) {
  const data = JSON.parse(text);
  check(only(data, COLUMNS), 'columns');
  check(
    COLUMNS.every((key) => Array.isArray(data[key]) && data[key].length === count),
    'row count',
  );
  return data.id.map((id, i) => {
    const row = { id };
    for (const key of COLUMNS) row[key] = data[key][i];
    check(typeof row.btih === 'string' && /^[\w-]{27}$/.test(row.btih), 'torrent ID');
    row.btih = unpack(row.btih);
    check(validBook(row), 'book');
    return row;
  });
}

export function readManifest(text) {
  check(typeof text === 'string' && text.length <= 192 * 1024, 'size');
  const m = JSON.parse(text);
  check(only(m, ['schema', 'name', 'source', 'created', 'rights', 'count', 'parts', 'withdrawn']), 'fields');
  check(m.schema === SCHEMA, 'schema');
  check(isText(m.name, 60) && m.source === 'archive.org', 'source');
  check(/^\d{4}-\d{2}-\d{2}$/.test(m.created), 'date');
  check(only(m.rights, ['basis', 'country', 'publishedUpTo']), 'rights');
  check(
    isText(m.rights.basis, 300) &&
      /^[A-Z]{2}$/.test(m.rights.country) &&
      isInt(m.rights.publishedUpTo, 1000, 9999),
    'rights',
  );
  check(Array.isArray(m.parts) && m.parts.length > 0 && m.parts.length <= MAX_PARTS, 'parts');
  for (const p of m.parts)
    check(
      only(p, ['sha256', 'bytes', 'count']) &&
        isDigest(p.sha256) &&
        isInt(p.bytes, 1, MAX_PART_BYTES) &&
        isInt(p.count, 1, PART_ROWS),
      'part',
    );
  check(new Set(m.parts.map((p) => p.sha256)).size === m.parts.length, 'repeated part');
  check(m.count === m.parts.reduce((n, p) => n + p.count, 0), 'total');
  // Books the publisher has taken back. A reader hides them even if an older
  // revision, or another part of this one, still lists them.
  check(Array.isArray(m.withdrawn) && m.withdrawn.length <= 2000 && m.withdrawn.every(isBtih), 'withdrawn');
  return m;
}
