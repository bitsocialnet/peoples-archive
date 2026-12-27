import assert from 'node:assert/strict';
import test from 'node:test';
import { bare, fileOf, isShared, piecesOf, readTorrent } from '../src/lib/torrent.ts';
import type { Bytes } from '../src/lib/torrent.ts';
import { item } from './fixture.ts';

const { book, torrent: raw, text } = item('testbook00one', 'A test book', { before: 700_001, lines: 9000, after: 600_003 });
const bytes = (data: Buffer): Bytes => new Uint8Array(data);

test('reads the file list once the torrent ID matches', async () => {
  const torrent = await readTorrent(bytes(raw), book);
  const file = fileOf(torrent, book, 'text');
  assert.deepEqual([file.path, file.offset, file.bytes], [book.id + '_djvu.txt', 700_001, text.length]);
  // What goes to readers has the same ID, and none of the addresses that came with it.
  const plain = bare(torrent);
  assert.deepEqual((await readTorrent(plain, book)).files, torrent.files);
  assert.ok(!Buffer.from(plain).includes('http'));
});
test('refuses another torrent, a damaged one and one for another item', async () => {
  const other = item('testbook00one', 'A test book', { before: 10, lines: 10, after: 10 });
  await assert.rejects(readTorrent(bytes(other.torrent), book), /changed/);
  await assert.rejects(readTorrent(bytes(raw).slice(0, -40), book), /integrity/);
  await assert.rejects(readTorrent(new TextEncoder().encode('<html>'), book), /integrity/);
  await assert.rejects(readTorrent(bytes(raw), { ...book, id: 'another' }), /integrity/);
  await assert.rejects(readTorrent(new TextEncoder().encode('d4:infod5:filesld6:lengthi1e4:pathl2:..eee'), book), /integrity/);
});
test('knows which pieces also hold other files', async () => {
  const torrent = await readTorrent(bytes(raw), book);
  const file = fileOf(torrent, book, 'text');
  const spans = piecesOf(torrent, file);
  assert.ok(spans[0].start < file.offset && spans[0].end > file.offset);
  assert.ok(spans[spans.length - 1].end >= file.offset + file.bytes);
  assert.deepEqual(
    spans.map((span) => isShared(span, file)),
    spans.map((_, i) => i === 0 || i === spans.length - 1),
  );
});
test('says so when a book has no text', async () => {
  const torrent = await readTorrent(bytes(raw), book);
  assert.throws(() => fileOf({ ...torrent, files: torrent.files.filter((f) => !f.path.endsWith('.txt')) }, book, 'text'), /format/);
});
