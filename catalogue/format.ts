// The peoples-archive/catalogue/3 and /4 formats, for lists of a few files or of millions.
//
// A small manifest names a series of parts by SHA-256. Each part is a
// gzip-compressed JSON object with one array per column and up to 20,000 rows,
// most used first. A reader can search the first part while the rest arrive,
// can fetch any part from anyone, and keeps parts that a new revision reuses.
//
// Each row is a `Book`. Most are books, and `kind` says when one is something else:
// a paper, a piece of music, a film, a picture or a program. It is either:
//   1. a scanned item at archive.org, whose torrent holds files with known names,
//   2. files in any other BitTorrent swarm, named one by one, or
//   3. in catalogue/4, an open-access work with verified HTTPS file locators (and
//      optional BitTorrent swarm, SHA-256 digests and DOI).
//
// catalogue/4 also has the columns `doi` and `kind`, each one only if a row in the part uses it.
//
// Node and browsers can both read it. Nothing here touches the network.
export const SCHEMA = 'peoples-archive/catalogue/3';
export const SCHEMA_V4 = 'peoples-archive/catalogue/4';
const isSchema = (v: unknown): v is typeof SCHEMA | typeof SCHEMA_V4 => v === SCHEMA || v === SCHEMA_V4;
// The key of the list that comes with the app. Other lists have their publisher's key.
export const BUILT_IN = 'archive.org';
export const PART_ROWS = 20_000;
const MAX_PARTS = 512;
// The most text one part may unpack to.
export const MAX_PART_TEXT = 32 * 1024 * 1024;
// Printing with movable type starts here. Earlier years are placeholders,
// other calendars or the date of a text rather than of the book.
const FIRST_YEAR = 1450;
export const MAX_PART_BYTES = 8 * 1024 * 1024;
const MAX_PACK_BYTES = 4 * 1024 * 1024;
export const MAX_MANIFEST = 512 * 1024;
const COLUMNS = ['id', 'title', 'author', 'volume', 'year', 'language', 'btih', 'files'] as const;
const EXTRA = ['doi', 'kind'] as const;

// What a row is. The order gives each one its number in the search database.
export const kinds = ['book', 'paper', 'music', 'film', 'image', 'software'] as const;
export type Kind = (typeof kinds)[number];
export const isKind = (v: unknown): v is Kind => typeof v === 'string' && (kinds as readonly string[]).includes(v);

// In the order they are offered. The order also gives each one its bit in the search database.
const bookFormats = ['epub', 'pdf', 'text', 'mobi', 'azw3', 'djvu', 'cbz', 'cbr', 'fb2', 'daisy'] as const;
const musicFormats = ['mp3', 'flac', 'ogg', 'm4a', 'wav'] as const;
const filmFormats = ['mp4', 'webm', 'ogv', 'mkv', 'avi'] as const;
const imageFormats = ['jpg', 'png', 'tiff'] as const;
const softwareFormats = ['zip', 'targz', 'iso', 'bundle'] as const;
export const formatNames = [...bookFormats, ...musicFormats, ...filmFormats, ...imageFormats, ...softwareFormats] as const;
export type Format = (typeof formatNames)[number];
// What each kind usually comes as. A list may say otherwise: an audiobook is a book.
export const formatsOf: Record<Kind, readonly Format[]> = {
  book: bookFormats,
  paper: ['pdf', 'text', 'epub', 'djvu'],
  music: musicFormats,
  film: filmFormats,
  image: imageFormats,
  software: softwareFormats,
};
// Without a list that says so, nothing tells a paper from a book.
export const kindOfFormat = (format: Format): Kind => kinds.find((kind) => formatsOf[kind].includes(format)) ?? 'book';
export const isFormat = (v: unknown): v is Format => typeof v === 'string' && (formatNames as readonly string[]).includes(v);
export const endings: Record<Format, string> = {
  epub: '.epub',
  pdf: '.pdf',
  text: '.txt',
  mobi: '.mobi',
  azw3: '.azw3',
  djvu: '.djvu',
  cbz: '.cbz',
  cbr: '.cbr',
  fb2: '.fb2',
  daisy: '_daisy.zip',
  mp3: '.mp3',
  flac: '.flac',
  ogg: '.ogg',
  m4a: '.m4a',
  wav: '.wav',
  mp4: '.mp4',
  webm: '.webm',
  ogv: '.ogv',
  mkv: '.mkv',
  avi: '.avi',
  jpg: '.jpg',
  png: '.png',
  tiff: '.tif',
  zip: '.zip',
  targz: '.tar.gz',
  iso: '.iso',
  bundle: '.bundle',
};
const otherEndings: Partial<Record<Format, readonly string[]>> = {
  ogg: ['.oga', '.opus'],
  m4a: ['.m4b'],
  mp4: ['.m4v'],
  jpg: ['.jpeg'],
  tiff: ['.tiff'],
  targz: ['.tgz'],
};
// How this path says that it has the format, or nothing if it doesn't.
export const endingOf = (format: Format, path: string): string | undefined =>
  [endings[format], ...(otherEndings[format] ?? [])].find((ending) => path.toLowerCase().endsWith(ending));
export const formatOf = (path: string): Format | undefined => formatNames.find((format) => endingOf(format, path));
// The path starts with the torrent's own name, as BitTorrent programs save it.
// In catalogue/4, a file may also carry a direct open-access HTTPS `url` and optional `sha256`.
export type ListedFile = { format: Format; path: string; bytes: number; url?: string; sha256?: string };

// `files` is only there for a torrent that archive.org did not make, or for
// open-access works with direct HTTPS file locators (catalogue/4, where `btih`
// may be empty). A year of 0 is an unknown one. Without a `kind`, it is a book.
export type Book = {
  id: string;
  title: string;
  author: string;
  volume: string;
  year: number;
  language: string;
  btih: string;
  formats: Format[];
  files?: ListedFile[];
  doi?: string;
  kind?: Exclude<Kind, 'book'>;
};
export const kindOf = ({ kind }: Pick<Book, 'kind'>): Kind => kind ?? 'book';
// `cid` is the IPFS address of the same bytes as base64 text, if the publisher put them there.
export type Part = { sha256: string; bytes: number; count: number; cid?: string };
// Small covers of `count` books in a row, starting at row `first`. See covers.ts.
export type Pack = { sha256: string; bytes: number; first: number; count: number };
export type Rights = { basis: string; country: string; publishedUpTo: number; license?: string };
export type Manifest = {
  schema: typeof SCHEMA | typeof SCHEMA_V4;
  name: string;
  about: string;
  created: string;
  // Why these files may be shared, if the publisher says so.
  rights: Rights | null;
  count: number;
  parts: Part[];
  covers: Pack[];
  withdrawn: string[];
};
type Unchecked<T> = { [K in keyof T]?: unknown };

const isItem = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(v) && !v.includes('..');
const isSourceId = (v: unknown): v is string =>
  typeof v === 'string' &&
  /^[a-z][a-z0-9-]{1,15}:[A-Za-z0-9._:/-]{1,120}$/.test(v) &&
  !v.startsWith('gutenberg:') &&
  !v.includes('..') &&
  !v.endsWith('/') &&
  !v.includes('://');
export const isCid = (v: unknown): v is string => typeof v === 'string' && /^(?:Qm[1-9A-HJ-NP-Za-km-z]{44}|b[a-z2-7]{58})$/.test(v);
const isBtih = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{40}$/.test(v);
const isDigest = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const isText = (v: unknown, max: number, min = 1): v is string =>
  typeof v === 'string' && v.length >= min && v.length <= max && v.trim() === v && !/[\p{Cc}\p{Cs}]/u.test(v);
const isInt = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max;
export const isOpenUrl = (v: unknown): v is string => {
  if (!isText(v, 600) || !URL.canParse(v)) return false;
  const url = new URL(v);
  return url.protocol === 'https:' && !url.username && !url.password;
};
export const isDoi = (v: unknown): v is string => typeof v === 'string' && /^10\.\d{4,9}\/[^\s\p{Cc}\p{Cs}]{1,200}$/u.test(v);
const only = <K extends string>(value: unknown, keys: readonly K[]): value is Record<K, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
function check(ok: boolean, what: string): asserts ok {
  if (!ok) throw Error('Invalid catalogue: ' + what);
}

export const fromHex = (hex: string): Uint8Array<ArrayBuffer> => Uint8Array.from(hex.match(/../g) ?? [], (b) => parseInt(b, 16));
export const toHex = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
// Infohashes do not compress, so store the 20 bytes as base64url and not hex.
const pack = (hex: string) =>
  hex
    ? btoa(String.fromCharCode(...fromHex(hex)))
        .replaceAll('+', '-')
        .replaceAll('/', '_')
        .replace('=', '')
    : '';
const unpack = (text: string) => (text ? toHex(Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0))) : '');

// A path that stays inside its folder, whatever program unpacks it.
function isPath(path: unknown): path is string {
  if (!isText(path, 600) || path !== path.normalize('NFC') || /[\\:*?"<>|\p{Cf}]/u.test(path)) return false;
  return path.split('/').every((part) => part.trim() === part && part !== '' && !part.startsWith('.') && !part.endsWith('.') && part.length <= 240);
}
export const isListedFile = (f: Unchecked<ListedFile>): f is ListedFile =>
  isFormat(f.format) &&
  isPath(f.path) &&
  !!endingOf(f.format, f.path) &&
  isInt(f.bytes, f.url !== undefined ? 0 : 1, 64 * 1024 ** 3) &&
  (f.url === undefined || isOpenUrl(f.url)) &&
  (f.sha256 === undefined || isDigest(f.sha256));
const distinct = (values: readonly unknown[]) => new Set(values).size === values.length;
export const isDirectBook = (b: Pick<Book, 'btih' | 'files'>): boolean => b.btih === '' && !!b.files?.length && b.files.every((f) => !!f.url);
export const needsV4 = (books: readonly Book[]): boolean =>
  books.some((b) => !b.btih || !!b.doi || !!b.kind || !!b.files?.some((f) => f.url !== undefined || f.sha256 !== undefined));

export function validBook(b: Unchecked<Book>): b is Book {
  const { id, btih, formats, files, doi, kind } = b;
  const isKnown = Array.isArray(formats) && formats.length > 0 && formats.every(isFormat) && distinct(formats);
  if (!isKnown || (doi !== undefined && !isDoi(doi)) || (kind !== undefined && (kind === 'book' || !isKind(kind)))) return false;
  if (btih === '') {
    if (!isSourceId(id) || !Array.isArray(files) || files.length !== formats.length) return false;
    if (!files.every((f, i) => isListedFile(f) && f.format === formats[i] && f.url !== undefined)) return false;
  } else {
    if (!isBtih(btih)) return false;
    if (
      files === undefined
        ? !isItem(id) || /^[a-f0-9]{40}(?:\.|$)/.test(id)
        : typeof id !== 'string' || !/^(?:\.[1-9]\d{0,4})?$/.test(id.slice(40)) || !id.startsWith(btih)
    )
      return false;
    if (files !== undefined && !(Array.isArray(files) && files.length === formats.length && files.every((f, i) => isListedFile(f) && f.format === formats[i])))
      return false;
  }
  return (
    isText(b.title, 300) &&
    isText(b.author, 200, 0) &&
    isText(b.volume, 40, 0) &&
    (b.year === 0 || isInt(b.year, FIRST_YEAR, 9999)) &&
    typeof b.language === 'string' &&
    /^[a-z]{0,3}$/.test(b.language)
  );
}
// Only the fields of a book, for keeping one that came from a wider record.
export const bookOnly = ({ id, title, author, volume, year, language, btih, formats, files, doi, kind }: Book): Book => ({
  id,
  title,
  author,
  volume,
  year,
  language,
  btih,
  formats,
  ...(files && { files }),
  ...(doi && { doi }),
  ...(kind && { kind }),
});

export function encodePart(books: readonly Book[]): string {
  check(books.length > 0 && books.length <= PART_ROWS && books.every(validBook), 'book');
  const cols = [...COLUMNS, ...EXTRA.filter((key) => books.some((b) => b[key] !== undefined))];
  // archive.org names its files after the item, so the formats are enough there.
  const listed = ({ formats, files }: Book) =>
    files?.map((f) => (f.url !== undefined || f.sha256 !== undefined ? [f.format, f.path, f.bytes, f.url ?? '', f.sha256 ?? ''] : [f.format, f.path, f.bytes])) ??
    formats.join(' ');
  return JSON.stringify(Object.fromEntries(cols.map((key) => [key, books.map((b) => (key === 'btih' ? pack(b.btih) : key === 'files' ? listed(b) : (b[key] ?? '')))])));
}

// `text` must already match the digest in the manifest.
export function decodePart(text: string, count: number): Book[] {
  const data: unknown = JSON.parse(text);
  const extra = EXTRA.filter((key) => data !== null && typeof data === 'object' && Object.hasOwn(data, key));
  const cols = [...COLUMNS, ...extra];
  check(only(data, cols), 'columns');
  const columns = {} as Record<(typeof cols)[number], unknown[]>;
  for (const key of cols) {
    const column = data[key];
    check(Array.isArray(column) && column.length === count, 'row count');
    columns[key] = column;
  }
  return columns.id.map((_, i) => {
    const row: Unchecked<Book> = {};
    for (const key of cols) row[key] = columns[key][i];
    check(typeof row.btih === 'string' && (row.btih === '' || /^[\w-]{27}$/.test(row.btih)), 'torrent ID');
    row.btih = unpack(row.btih);
    for (const key of extra) if (row[key] === '') delete row[key];
    const { files } = row;
    if (typeof files === 'string') {
      row.formats = files.split(' ');
      delete row.files;
    } else {
      check(Array.isArray(files) && files.length <= formatNames.length && files.every((f) => Array.isArray(f) && (f.length === 3 || f.length === 5)), 'files');
      row.files = (files as unknown[][]).map(([format, path, bytes, url, sha256]) => ({
        format,
        path,
        bytes,
        ...(url ? { url } : {}),
        ...(sha256 ? { sha256 } : {}),
      }));
      row.formats = (files as unknown[][]).map(([format]) => format);
    }
    check(validBook(row), 'book');
    return row;
  });
}

export function readManifest(text: string): Manifest {
  check(typeof text === 'string' && text.length <= MAX_MANIFEST, 'size');
  const m: unknown = JSON.parse(text);
  check(only(m, ['schema', 'name', 'about', 'created', 'rights', 'count', 'parts', 'covers', 'withdrawn']), 'fields');
  const { schema, name, about, created, rights, count, parts, covers, withdrawn } = m;
  check(isSchema(schema), 'schema');
  check(isText(name, 60) && isText(about, 300, 0), 'name');
  check(typeof created === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(created), 'date');
  let terms: Rights | null = null;
  if (rights !== null) {
    const licensed = only(rights, ['basis', 'country', 'publishedUpTo', 'license']);
    check(licensed || only(rights, ['basis', 'country', 'publishedUpTo']), 'rights');
    const { basis, country, publishedUpTo } = rights as Record<string, unknown>;
    const license = licensed ? (rights as Record<string, unknown>).license : undefined;
    check(
      isText(basis, 300) &&
        typeof country === 'string' &&
        /^[A-Z]{2}$/.test(country) &&
        (publishedUpTo === 0 || isInt(publishedUpTo, 1000, 9999)) &&
        (license === undefined || isText(license, 120)),
      'rights',
    );
    terms = { basis, country, publishedUpTo, ...(license !== undefined && { license }) };
  }
  check(Array.isArray(parts) && parts.length > 0 && parts.length <= MAX_PARTS, 'parts');
  const listed = parts.map((p: unknown): Part => {
    const hosted = only(p, ['sha256', 'bytes', 'count', 'cid']);
    check(hosted || only(p, ['sha256', 'bytes', 'count']), 'part');
    const { sha256, bytes, count } = p;
    check(isDigest(sha256) && isInt(bytes, 1, MAX_PART_BYTES) && isInt(count, 1, PART_ROWS), 'part');
    check(!hosted || isCid(p.cid), 'part address');
    return { sha256, bytes, count, ...(hosted && isCid(p.cid) && { cid: p.cid }) };
  });
  check(distinct(listed.map((p) => p.sha256)), 'repeated part');
  check(isInt(count, 1, Number.MAX_SAFE_INTEGER) && count === listed.reduce((n, p) => n + p.count, 0), 'total');
  check(Array.isArray(covers) && covers.length <= 2000, 'covers');
  let next = 1;
  const packs = covers.map((p: unknown): Pack => {
    check(only(p, ['sha256', 'bytes', 'first', 'count']), 'covers');
    const { sha256, bytes, first, count } = p;
    check(isDigest(sha256) && isInt(bytes, 1, MAX_PACK_BYTES) && isInt(first, next, MAX_PARTS * PART_ROWS) && isInt(count, 1, 200), 'covers');
    next = first + count;
    return { sha256, bytes, first, count };
  });
  // Books the publisher has taken back. A reader hides them even if an older
  // revision, or another part of this one, still lists them.
  check(Array.isArray(withdrawn) && withdrawn.length <= 2000 && withdrawn.every((w) => isBtih(w) || isSourceId(w)), 'withdrawn');
  return { schema, name, about, created, rights: terms, count, parts: listed, covers: packs, withdrawn };
}
