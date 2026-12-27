// Small made-up books, packed the way archive.org packs its items.
import { createHash, randomBytes } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { SCHEMA, encodePart } from '../catalogue/format.ts';
import type { Book, Manifest } from '../catalogue/format.ts';
import { bencode, packsOf } from '../indexers/make.ts';
import type { Value } from '../indexers/make.ts';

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
  const book: Book = { id, title, author: 'A. Tester', volume: '', year: 1901, language: 'eng', btih: sha1(bencode(info)).toString('hex'), formats: ['text'] };
  return { book, files, torrent, text };
}

export function catalogueOf(books: Book[], covers: (Buffer | undefined)[] = []): Map<string, Buffer> {
  const { packs, files } = packsOf(covers);
  const part = gzipSync(encodePart(books));
  const sha256 = createHash('sha256').update(part).digest('hex');
  const manifest: Manifest = {
    schema: SCHEMA,
    name: 'Test books',
    about: '',
    created: '2026-12-27',
    rights: { basis: 'Made up for a test', country: 'US', publishedUpTo: 1930 },
    count: books.length,
    parts: [{ sha256, bytes: part.length, count: books.length }],
    covers: packs,
    withdrawn: [],
  };
  return new Map([
    ['manifest.json', Buffer.from(JSON.stringify(manifest))],
    [sha256 + '.part', part],
    ...files.map((f) => [f.sha256 + '.covers', Buffer.from(f.data)] as const),
  ]);
}
