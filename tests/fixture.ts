// Small made-up books, packed the way archive.org packs its items.
import { createHash, randomBytes } from 'node:crypto';
import { Readable } from 'node:stream';
import { gzipSync } from 'node:zlib';
import { SCHEMA, encodePart } from '../catalogue/format.ts';
import type { Book, Manifest } from '../catalogue/format.ts';
import { booksIn } from '../indexers/files.ts';
import { bencode, packsOf, torrentOf } from '../indexers/make.ts';
import type { Value } from '../indexers/make.ts';
import { openTorrent } from '../src/lib/torrent.ts';

const sha1 = (data: Buffer) => createHash('sha1').update(data).digest();

// A real PDF with one empty page, and noise that readers skip.
const blankPdf = (noise: number) =>
  Buffer.concat([
    Buffer.from(
      '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 400]>>endobj\n%',
    ),
    Buffer.from(randomBytes(noise).toString('hex')),
    Buffer.from('\ntrailer<</Root 1 0 R>>\n%%EOF\n'),
  ]);

// A folder of books in a torrent that archive.org had nothing to do with.
export async function folder(name: string, files: Record<string, Buffer>): Promise<{ books: Book[]; torrent: Buffer }> {
  const sizes = Object.entries(files).map(([path, data]) => ({ path, bytes: data.length }));
  const torrent = await torrentOf(name, sizes, Readable.from(Object.values(files)), []);
  return { books: booksIn(await openTorrent(new Uint8Array(torrent))).books, torrent };
}

export type Item = { book: Book; files: Map<string, Buffer>; torrent: Buffer; text: Buffer };
export function item(id: string, title: string, sizes: { before: number; lines: number; after: number; scans?: number }): Item {
  const pieceLength = 256 * 1024;
  const text = Buffer.from(Array.from({ length: sizes.lines }, (_, i) => `Line ${i + 1} of ${title}. ${randomBytes(20).toString('hex')}\n\n`).join(''));
  const files = new Map<string, Buffer>([
    [id + '_chocr.html.gz', randomBytes(sizes.before)],
    [id + '_djvu.txt', text],
    [id + '_djvu.xml', randomBytes(sizes.after)],
  ]);
  if (sizes.scans) {
    files.set(id + '.epub', Buffer.concat([Buffer.from('PK\u0003\u0004'), randomBytes(sizes.scans)]));
    files.set(id + '_bw.pdf', Buffer.concat([Buffer.from('%PDF-1.4\n'), randomBytes(sizes.scans * 2)]));
    files.set(id + '.pdf', blankPdf(sizes.scans));
  }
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
  const book: Book = {
    id,
    title,
    author: 'A. Tester',
    volume: '',
    year: 1901,
    language: 'eng',
    btih: sha1(bencode(info)).toString('hex'),
    formats: sizes.scans ? ['epub', 'pdf', 'text', 'djvu'] : ['text'],
  };
  return { book, files, torrent, text };
}

export function catalogueOf(books: Book[], covers: (Buffer | undefined)[] = [], name = 'Test books'): Map<string, Buffer> {
  const { packs, files } = packsOf(covers);
  const part = gzipSync(encodePart(books));
  const sha256 = createHash('sha256').update(part).digest('hex');
  const manifest: Manifest = {
    schema: SCHEMA,
    name,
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
