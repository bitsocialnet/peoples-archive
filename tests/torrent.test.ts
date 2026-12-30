import assert from 'node:assert/strict';
import test from 'node:test';
import { formatNames as allFormats, isFormat } from '../catalogue/format.ts';
import { looksRight, pickFormat, sizesIn } from '../src/lib/formats.ts';
import { bare, btihIn, fileOf, isShared, piecesOf, readTorrent } from '../src/lib/torrent.ts';
import type { Bytes } from '../src/lib/torrent.ts';
import { folder, item } from './fixture.ts';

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
test('finds the torrent ID in a magnet link, in either way of writing it', () => {
  const id = '0123456789abcdef0123456789abcdef01234567';
  assert.equal(btihIn(`magnet:?dn=A+book&xt=urn:btih:${id.toUpperCase()}&tr=udp://x`), id);
  assert.equal(btihIn('magnet:?xt=urn:btih:AERUKZ4JVPG66AJDIVTYTK6N54ASGRLH'), id);
  for (const other of ['magnet:?dn=A', 'magnet:?xt=urn:btih:abc', 'magnet:?xt=urn:btmh:1220' + 'a'.repeat(64), 'hello']) assert.equal(btihIn(other), undefined);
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
test('offers what the torrent holds, with its size', async () => {
  const { book: many, torrent: packed, files } = item('testbook00two', 'Another test book', { before: 10, lines: 10, after: 10, scans: 5000 });
  const sizes = sizesIn(await readTorrent(bytes(packed), many), many, many.formats);
  // The archive says DjVu as well. Of the two PDFs, the one with every page as it was scanned is meant.
  assert.deepEqual(Object.keys(sizes).toSorted(), ['epub', 'pdf', 'text']);
  assert.deepEqual(sizes.pdf, { bytes: files.get(many.id + '.pdf')?.length, path: many.id + '.pdf' });
  assert.deepEqual([pickFormat(many.formats, 'pdf'), pickFormat(many.formats, 'cbz'), pickFormat([], 'pdf')], ['pdf', many.formats[0], undefined]);
});
test('finds a book in somebody else’s torrent by the path in the list', async () => {
  const comics = await folder('Comics', { 'Krazy Kat.cbr': Buffer.alloc(900, 1), 'Little Nemo.cbz': Buffer.alloc(700, 2), 'Little Nemo.pdf': Buffer.alloc(500, 3) });
  const [, nemo] = comics.books;
  const torrent = await readTorrent(bytes(comics.torrent), nemo);
  assert.deepEqual(Object.entries(sizesIn(torrent, nemo, nemo.formats)).map(([format, { bytes: size }]) => [format, size]).toSorted(), [['cbz', 700], ['pdf', 500]]); // prettier-ignore
  assert.throws(() => fileOf(torrent, nemo, 'cbr'), /format/);
});
test('notices a file that is not what its name says', () => {
  const zip = 'PK\u0003\u0004';
  const kindle = '\0'.repeat(60) + 'BOOKMOBI';
  const [matroska, box] = ['\u001A\u0045\u00DF\u00A3', '1234ftyp'];
  const starts = {
    epub: zip, pdf: '%PDF-1.7', text: 'Once', mobi: kindle, azw3: kindle, djvu: 'AT&TFORM', cbz: zip, cbr: 'Rar!\u001A\u0007', fb2: '<?xml', daisy: zip,
    mp3: 'ID3', flac: 'fLaC', ogg: 'OggS', m4a: box, wav: 'RIFF1234WAVE', mp4: box, webm: matroska, ogv: 'OggS', mkv: matroska, avi: 'RIFF1234AVI ',
    jpg: '\u00FF\u00D8\u00FF', png: '\u0089PNG', tiff: 'II*\0', zip, targz: '\u001F\u008B', iso: '\0', bundle: '# v2 git bundle\n',
  }; // prettier-ignore
  assert.deepEqual(Object.keys(starts).toSorted(), [...allFormats].toSorted());
  for (const [format, start] of Object.entries(starts)) {
    assert.ok(isFormat(format));
    assert.ok(looksRight(format, bytes(Buffer.from(start + ' and more', 'latin1'))), format);
    assert.equal(looksRight(format, bytes(Buffer.from('\0' + start, 'latin1'))), format === 'pdf' || format === 'iso', format);
  }
  // An MP3 can also start with a frame of sound, after a little silence.
  assert.deepEqual([looksRight('mp3', bytes(Buffer.from([0, 0, 0xff, 0xfb, 1]))), looksRight('mp3', bytes(Buffer.from('<html>')))], [true, false]);
  assert.ok(looksRight('zip', bytes(Buffer.from('PK\u0005\u0006' + '\0'.repeat(18)))));
});
