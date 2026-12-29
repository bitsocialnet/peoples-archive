import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { gzipSync } from 'node:zlib';
import { safePath } from '../desktop/src/items.ts';
import { FileStore } from './file-store.ts';
import { SCHEMA, SCHEMA_V4, encodePart, needsV4 } from './format.ts';
import type { Book, Manifest } from './format.ts';
import type { Found } from './store.ts';

const make = (n: number, title: string, author: string, year: number, language = 'eng'): Book => ({
  id: 'item' + n,
  title,
  author,
  volume: '',
  year,
  language,
  btih: String(n).padStart(40, '0'),
  formats: n === 5 ? ['text'] : ['pdf', 'text'],
});
const first = [
  make(1, 'Frankenstein, or, The Modern Prometheus', 'Mary Shelley', 1831),
  make(2, 'Hamlet', 'William Shakespeare', 1604),
  make(3, 'Histoire de la Révolution', 'Jules Michelet', 1847, 'fre'),
];
const second = [make(4, 'Frankenstein', 'Mary Shelley', 1869), make(5, 'Shakespeare and his times', 'Nathan Drake', 1817)];
const packed = [first, second].map((rows) => gzipSync(encodePart(rows)));
const manifest = (withdrawn: string[] = []) =>
  JSON.stringify({
    schema: SCHEMA,
    name: 'Test',
    about: '',
    created: '2026-12-27',
    rights: { basis: 'Test', country: 'US', publishedUpTo: 1930 },
    count: 5,
    parts: packed.map((data, i) => ({
      sha256: createHash('sha256').update(data).digest('hex'),
      bytes: data.length,
      count: [first, second][i].length,
    })),
    covers: [],
    withdrawn,
  });
function folder(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'pa-store-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const ids = ({ rows }: Found) => rows.map((r) => r.id);

test('search, sort and filter in the order of the catalogue', (t) => {
  const store = new FileStore(join(folder(t), 'a.sqlite'), manifest());
  store.add(packed[0]);
  assert.deepEqual(ids(store.search({ text: 'frankenstein' })), ['item1']);
  assert.equal(store.complete, false);
  store.add(packed[1]);
  assert.equal(store.complete, true);
  assert.equal(store.ready, 5);
  assert.deepEqual(ids(store.search({})), ['item1', 'item2', 'item3', 'item4', 'item5']);
  assert.deepEqual(ids(store.search({ text: 'Frankenst' })), ['item1', 'item4']);
  assert.deepEqual(ids(store.search({ text: 'shelley 1869' })), ['item4']);
  assert.deepEqual(ids(store.search({ text: 'revolution' })), ['item3']);
  assert.deepEqual(ids(store.search({ order: 'old' })), ['item2', 'item5', 'item1', 'item3', 'item4']);
  assert.deepEqual(ids(store.search({ author: 'Mary Shelley', order: 'new' })), ['item4', 'item1']);
  assert.deepEqual(ids(store.search({ language: 'fre' })), ['item3']);
  assert.deepEqual(ids(store.search({ text: 'shakespeare', period: 0 })), ['item2']);
  assert.equal(store.search({ offset: 4 }).total, 5);
  // Search syntax and quotes are only words to look for.
  for (const text of ['"', 'NOT', "x' OR 1=1 --", '*', 'line:frankenstein', '()', '-frankenstein']) assert.ok(store.search({ text }).rows.length <= 5, text);
  assert.deepEqual(ids(store.search({ text: 'NOT frankenstein' })), []);
  assert.deepEqual(store.facet('language', {}), [
    ['eng', 4],
    ['fre', 1],
  ]);
  assert.deepEqual(store.facet('language', {}), [
    ['eng', 4],
    ['fre', 1],
  ]);
  assert.deepEqual(store.facet('language', { language: 'fre', text: 'histoire' }), [['fre', 1]]);
  assert.deepEqual(store.facet('period', {}), [
    [0, 1],
    [1, 3],
    [2, 1],
  ]);
  assert.deepEqual(store.facet('author', { text: 'frankenstein' }), [['Mary Shelley', 2]]);
  assert.equal(store.get(1)?.btih, first[0].btih);
  assert.equal(store.get(99), undefined);
  store.close();
});

test('loading continues after a restart and refuses altered parts', (t) => {
  const file = join(folder(t), 'a.sqlite');
  let store = new FileStore(file, manifest());
  store.add(packed[0]);
  store.close();
  store = new FileStore(file, manifest());
  assert.equal(store.ready, 3);
  assert.throws(() => store.add(packed[0]), /integrity/);
  const altered = Buffer.from(packed[1]);
  altered[20] ^= 1;
  assert.throws(() => store.add(altered), /integrity/);
  assert.equal(store.search({}).total, 3);
  store.add(packed[1]);
  assert.equal(store.search({}).total, 5);
  store.close();
  const other = JSON.parse(manifest()) as Manifest;
  other.parts.reverse();
  assert.throws(() => new FileStore(file, JSON.stringify(other)), /Another catalogue/);
});

test('a withdrawn book is not listed', (t) => {
  const store = new FileStore(join(folder(t), 'a.sqlite'), manifest([first[0].btih]));
  packed.forEach((data) => store.add(data));
  assert.deepEqual(ids(store.search({ text: 'frankenstein' })), ['item4']);
  store.close();
});

test('a saved file stays inside its own folder', () => {
  const b = first[0];
  assert.equal(safePath(b, 'pdf', 'item1/item1.pdf'), true);
  assert.equal(safePath(b, 'pdf', 'item1/part/scan.PDF'), true);
  for (const path of ['item1.pdf', '../item1/a.pdf', 'item1/../../a.pdf', '/item1/a.pdf', 'item1//a.pdf', 'item1/a.txt', 'item1\\a.pdf', 'item2/a.pdf', null])
    assert.equal(safePath(b, 'pdf', path), false, String(path));
});

test('upgrades a pre-v4 SQLite cache in place without discarding indexed parts', (t) => {
  const file = join(folder(t), 'legacy.sqlite');
  const legacy = new DatabaseSync(file);
  legacy.exec(`CREATE TABLE kept (name TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE part (i INTEGER PRIMARY KEY, sha256 TEXT NOT NULL);
    CREATE TABLE book (n INTEGER PRIMARY KEY, id TEXT NOT NULL, title TEXT NOT NULL,
      author TEXT NOT NULL, volume TEXT NOT NULL, year INTEGER NOT NULL, language TEXT NOT NULL, btih BLOB NOT NULL,
      formats INTEGER NOT NULL, files TEXT NOT NULL);
    CREATE INDEX by_year ON book (year, n);
    CREATE VIRTUAL TABLE words USING fts5(line, content='', detail=none, columnsize=0,
      prefix='1 2 3', tokenize='unicode61 remove_diacritics 2');`);
  const partDigest = createHash('sha256').update(packed[0]).digest('hex');
  legacy.prepare('INSERT INTO part VALUES (0, ?)').run(partDigest);
  legacy
    .prepare('INSERT INTO book VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run('item1', 'Frankenstein, or, The Modern Prometheus', 'Mary Shelley', '', 1831, 'eng', Buffer.from(first[0].btih, 'hex'), 3, '');
  legacy.prepare('INSERT INTO words (rowid, line) VALUES (1, ?)').run('Frankenstein, or, The Modern Prometheus Mary Shelley  1831');
  legacy.close();

  const upgraded = new FileStore(file, manifest());
  assert.equal(upgraded.parts, 1);
  assert.equal(upgraded.ready, 3);
  assert.deepEqual(ids(upgraded.search({ text: 'frankenstein' })), ['item1']);
  upgraded.add(packed[1]);
  assert.equal(upgraded.complete, true);
  upgraded.close();
});

test('a list can hold every kind of file, and each kind can be searched alone', (t) => {
  const rows: Book[] = [
    { ...make(1, 'The Entertainer', 'Scott Joplin', 1902), kind: 'music', formats: ['mp3', 'flac'] },
    make(2, 'A Trip to the Moon', 'Jules Verne', 1865),
    { ...make(3, 'A Trip to the Moon', 'Georges Méliès', 1902), kind: 'film', formats: ['mp4'] },
    { ...make(4, 'Moon photographs', 'Lick Observatory', 1895), kind: 'image', formats: ['jpg', 'tiff'] },
  ];
  const listed = (books: Book[]) => {
    const data = gzipSync(encodePart(books));
    const parts = [{ sha256: createHash('sha256').update(data).digest('hex'), bytes: data.length, count: books.length }];
    const text = JSON.stringify({ schema: needsV4(books) ? SCHEMA_V4 : SCHEMA, name: 'Mixed', about: '', created: '2026-12-28', rights: null, count: books.length, parts, covers: [], withdrawn: [] }); // prettier-ignore
    const store = new FileStore(join(folder(t), 'a.sqlite'), text);
    store.add(data);
    return store;
  };
  const store = listed(rows);
  assert.equal(needsV4(rows), true);
  assert.deepEqual(ids(store.search({ kind: 'film' })), ['item3']);
  assert.deepEqual(ids(store.search({ kind: 'book', text: 'moon' })), ['item2']);
  assert.deepEqual([store.search({ text: 'moon' }).total, store.search({ kind: 'software' }).total], [3, 0]);
  assert.deepEqual([store.get(1)?.kind, store.get(2)?.kind, store.get(1)?.formats], ['music', undefined, ['mp3', 'flac']]);
  // The number behind each tab ignores the tab that is open, and nothing else.
  assert.deepEqual(new Map(store.facet('kind', { kind: 'film' })), new Map<string | number, number>([['book', 1], ['music', 1], ['film', 1], ['image', 1]])); // prettier-ignore
  assert.deepEqual(new Map(store.facet('kind', { text: 'joplin' })), new Map([['music', 1]]));
  assert.deepEqual(new Map(store.facet('format', { kind: 'image' })), new Map<string | number, number>([['jpg', 1], ['tiff', 1]])); // prettier-ignore
  // A list of books only needs no look at each row.
  const books = listed(first);
  assert.deepEqual([books.search({ kind: 'book' }).total, books.search({ kind: 'music' }).total], [3, 0]);
  assert.deepEqual(books.facet('kind', { text: 'hamlet', kind: 'music' }), [['book', 1]]);
  assert.throws(() => encodePart([{ ...rows[0], kind: 'game' as 'music' }]), /book/);
  assert.throws(() => encodePart([{ ...rows[0], kind: 'book' as 'music' }]), /book/);
});
