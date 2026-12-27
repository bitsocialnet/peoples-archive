import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { gzipSync } from 'node:zlib';
import { safePath } from '../desktop/src/items.ts';
import { FileStore } from './file-store.ts';
import { SCHEMA, encodePart } from './format.ts';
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
