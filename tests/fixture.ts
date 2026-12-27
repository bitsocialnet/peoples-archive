// Small made-up books, packed the way archive.org packs its items.
import { createHash, randomBytes } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { encodePart } from '../catalogue/format.ts';
import type { Book, Manifest } from '../catalogue/format.ts';

type Value = number | string | Buffer | Value[] | { [key: string]: Value };
function bencode(value: Value): Buffer {
  if (typeof value === 'number') return Buffer.from(`i${value}e`);
  if (typeof value === 'string') return bencode(Buffer.from(value));
  if (Buffer.isBuffer(value)) return Buffer.concat([Buffer.from(value.length + ':'), value]);
  if (Array.isArray(value)) return Buffer.concat([Buffer.from('l'), ...value.map(bencode), Buffer.from('e')]);
  const keys = Object.keys(value).sort();
  return Buffer.concat([Buffer.from('d'), ...keys.flatMap((key) => [bencode(key), bencode(value[key])]), Buffer.from('e')]);
}
const sha1 = (data: Buffer) => createHash('sha1').update(data).digest();

export type Item = { book: Book; files: Map<string, Buffer>; torrent: Buffer; text: Buffer };
export function item(id: string, title: string, sizes: { before: number; lines: number; after: number }, pieceLength = 256 * 1024): Item {
  const text = Buffer.from(Array.from({ length: sizes.lines }, (_, i) => `Line ${i + 1} of ${title}. ${randomBytes(20).toString('hex')}\n\n`).join(''));
  const files = new Map<string, Buffer>([
    [id + '_chocr.html.gz', randomBytes(sizes.before)],
    [id + '_djvu.txt', text],
    [id + '_djvu.xml', randomBytes(sizes.after)],
  ]);
  const all = Buffer.concat([...files.values()]);
  const pieces = Buffer.concat(Array.from({ length: Math.ceil(all.length / pieceLength) }, (_, i) => sha1(all.subarray(i * pieceLength, (i + 1) * pieceLength))));
  const info: Value = {
    files: [...files].map(([name, data]) => ({ length: data.length, path: [name], sha1: sha1(data).toString('hex') })),
    name: id,
    'piece length': pieceLength,
    pieces,
  };
  // The real ones also name trackers and web addresses. The web app must use neither.
  const torrent = bencode({ announce: 'http://bt1.archive.org:6969/announce', info, 'url-list': ['https://archive.org/download/'] });
  files.set(id + '_archive.torrent', torrent);
  const book: Book = { id, title, author: 'A. Tester', volume: '', year: 1901, language: 'eng', btih: sha1(bencode(info)).toString('hex') };
  return { book, files, torrent, text };
}

export function catalogueOf(books: Book[]): Map<string, Buffer> {
  const part = gzipSync(encodePart(books));
  const sha256 = createHash('sha256').update(part).digest('hex');
  const manifest: Manifest = {
    schema: 'peoples-archive/catalogue/2',
    name: 'Test books',
    source: 'archive.org',
    created: '2026-12-27',
    rights: { basis: 'Made up for a test', country: 'US', publishedUpTo: 1930 },
    count: books.length,
    parts: [{ sha256, bytes: part.length, count: books.length }],
    withdrawn: [],
  };
  return new Map([
    ['manifest.json', Buffer.from(JSON.stringify(manifest))],
    [sha256 + '.part', part],
  ]);
}
