import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodePack, isWhitePage, packFor } from '../catalogue/covers.ts';
import { decodePart, readManifest } from '../catalogue/format.ts';
import type { Book } from '../catalogue/format.ts';
import { gunzipSync } from 'node:zlib';
import { openTorrent, readTorrent } from '../src/lib/torrent.ts';
import { archiveBook, bencode, booksIn, guess, listOf, packsOf, postOf, readCsv, stemOf, torrentOf, writeCsv } from './make.ts';

const data = (size: number, fill: number) => Buffer.alloc(size, fill);
async function* inTurn(blocks: Buffer[]) {
  yield* blocks;
}
const files = [
  { path: 'Jane Austen - Emma (1816).epub', bytes: 100_000 },
  { path: 'Jane Austen - Emma (1816).pdf', bytes: 70_000 },
  { path: 'comics/Little Nemo.cbz', bytes: 5 },
  { path: 'notes.nfo', bytes: 3 },
];
const packed = async () => new Uint8Array(await torrentOf('My books', files, inTurn(files.map((f, i) => data(f.bytes, i))), ['wss://tracker.example/']));
const about = { name: 'Mine', about: '', created: '2026-12-27', withdrawn: [] };

test('packs a folder, and finds its books again', async () => {
  const torrent = await openTorrent(await packed());
  assert.equal(torrent.total, 170_008);
  const { books, details, skipped } = booksIn(torrent, new Map());
  assert.deepEqual([books.length, skipped], [2, []]);
  const [emma, nemo] = books;
  assert.deepEqual([emma.title, emma.author, emma.year, emma.formats, emma.id], ['Emma', 'Jane Austen', 1816, ['epub', 'pdf'], torrent.btih + '.1']);
  assert.deepEqual([nemo.title, nemo.year, nemo.files?.[0].path], ['Little Nemo', 0, 'My books/comics/Little Nemo.cbz']);
  // The reader's app finds the same files by what the list says.
  assert.equal((await readTorrent(await packed(), emma)).btih, emma.btih);
  // What the publisher corrects in the spreadsheet counts.
  const [, row] = readCsv(writeCsv(details));
  assert.equal(row.title, 'Little Nemo');
  const known = new Map([[row.file, { ...details[1], title: 'Little Nemo, "in Slumberland"', author: 'Winsor McCay', year: '1905', language: 'English' }]]);
  const again = booksIn(torrent, new Map(readCsv(writeCsv([...known.values()])).map((r) => [r.file, r as (typeof details)[0]])));
  assert.deepEqual(
    [again.books[1].title, again.books[1].author, again.books[1].year, again.books[1].language],
    ['Little Nemo, "in Slumberland"', 'Winsor McCay', 1905, 'eng'],
  );
});
test('reads a torrent of a single file', async () => {
  const info = { name: 'Emma.epub', length: 10, 'piece length': 16384, pieces: data(20, 7) };
  const torrent = await openTorrent(new Uint8Array(bencode({ info })));
  const { books } = booksIn(torrent, new Map());
  assert.deepEqual([books[0].id, books[0].files], [torrent.btih, [{ format: 'epub', path: 'Emma.epub', bytes: 10 }]]);
  assert.equal((await openTorrent(new Uint8Array(bencode({ info: { ...info, private: 1 } })))).closed, true);
});
test('offers only the formats that an archive.org torrent holds', async () => {
  const names = ['item00.pdf', 'item00_bw.pdf', 'item00_djvu.txt', 'item00_encrypted.epub', 'item00_meta.xml'];
  const info = { name: 'item00', files: names.map((name) => ({ length: 10, path: [name] })), 'piece length': 16384, pieces: data(20, 7) };
  const book = archiveBook(await openTorrent(new Uint8Array(bencode({ info }))), {
    title: 'Emma /',
    creator: 'Austen, Jane, 1775-1817',
    date: '1816-01-01',
    language: 'eng',
  });
  assert.deepEqual([book.id, book.title, book.author, book.year, book.formats], ['item00', 'Emma', 'Jane Austen', 1816, ['pdf', 'text']]);
});
test('a short list goes into the post, a long one needs a place', async () => {
  const { books } = booksIn(await openTorrent(await packed()), new Map());
  const made = listOf(books, about);
  const [{ data: part }] = made.parts;
  assert.deepEqual(decodePart(gunzipSync(part).toString('utf8'), 2), books);
  assert.ok((await postOf(made, []))?.includes('"list"'));
  assert.ok((await postOf(made, ['https://example.org/mine/']))?.includes('"sha256"'));
  const many = Array.from({ length: 3000 }, (_, i): Book => ({
    ...books[0],
    id: 'item' + i,
    files: undefined,
    btih: (i * 7919).toString(16).padStart(40, 'a'),
    title: 'Book ' + Math.sin(i),
  }));
  assert.equal(
    await postOf(
      listOf(
        many.map((b) => ({ ...b, files: undefined })),
        about,
      ),
      [],
    ),
    undefined,
  );
});
test('guesses from a file name', () => {
  assert.deepEqual([guess('a/Emma').title, guess('Emma').author, guess('H. G. Wells – The Time Machine [1895]').year], ['Emma', '', '1895']);
});

test('covers travel in packs, and only as pictures', async () => {
  const jpeg = (n: number) => Uint8Array.from([0xff, 0xd8, 0xff, n]);
  const covers = Array.from({ length: 130 }, (_, i) => (i === 61 ? undefined : i === 62 ? new TextEncoder().encode('<svg onload="x"/>') : jpeg(i)));
  const { packs, files: made_ } = packsOf(covers);
  assert.deepEqual(packs.map((p) => [p.first, p.count]), [[1, 60], [61, 60], [121, 10]]); // prettier-ignore
  const pack = packFor(packs, 62);
  assert.equal(pack, packs[1]);
  assert.equal(packFor(packs, 131), undefined);
  const back = decodePack(new Uint8Array(made_[1].data), packs[1]);
  assert.deepEqual([back[0], back[1], back[2]], [jpeg(60), undefined, undefined]);
  assert.throws(() => decodePack(new Uint8Array(made_[1].data).slice(0, -1), packs[1]), /Invalid covers/);
  assert.throws(() => decodePack(new Uint8Array(made_[1].data), { count: 61 }), /Invalid covers/);
  // Books without a cover need no pack, and a list with covers can still go into a post without them.
  assert.deepEqual(packsOf(Array.from({ length: 60 }, () => undefined)).packs, []);
  const { books } = booksIn(await openTorrent(await packed()), new Map());
  assert.equal(stemOf(books[0].files![0]), 'My books/Jane Austen - Emma (1816)');
  const made = listOf(books, about, [jpeg(1)]);
  assert.equal(readManifest(made.manifest).covers.length, 1);
  assert.ok(await postOf(made, []));
});
test('a nearly white page is not a cover', () => {
  const page = (light: number) => Uint8ClampedArray.from(Array.from({ length: 400 }, (_, i) => (i < light * 4 ? 250 : 40)));
  assert.deepEqual([isWhitePage(page(90)), isWhitePage(page(60))], [true, false]);
});
