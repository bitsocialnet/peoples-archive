import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { gzipSync } from 'node:zlib';
import { FileStore } from './file-store.ts';
import { SCHEMA, decodePart, encodePart, validBook } from './format.ts';
import type { Book, Format } from './format.ts';
import { Shelves } from './shelves.ts';
import { rankOf } from './store.ts';
import type { FoundBook } from './shelves.ts';
import { decodePack, encodePack, imageType, packFor, pictureAt } from './covers.ts';

const make = (id: string, title: string, year: number, formats: Format[] = ['pdf', 'text'], author = 'Ann Author'): Book => ({
  id,
  title,
  author,
  volume: '',
  year,
  language: 'eng',
  btih: createHash('sha1').update(id).digest('hex'),
  formats,
});
const btih = createHash('sha1').update('comic').digest('hex');
const comic: Book = {
  ...make(btih + '.2', 'A comic', 0, ['cbz']),
  btih,
  files: [{ format: 'cbz', path: 'Comics/Issue 2.cbz', bytes: 1234 }],
};
const large = Array.from({ length: 130 }, (_, i) => make('large' + i, `Large ${i}`, 1700 + i));
const small = [
  make('small0', 'Small first', 1900, ['epub']),
  make('large3', 'Large 3, better described', 1703, ['pdf', 'epub']),
  comic,
  make('small1', 'Small last', 1650),
];
function store(t: TestContext, books: Book[], load = true) {
  const data = gzipSync(encodePart(books));
  const part = { sha256: createHash('sha256').update(data).digest('hex'), bytes: data.length, count: books.length };
  const manifest = { schema: SCHEMA, name: 'Test', about: '', created: '2026-12-27', rights: null, count: books.length, parts: [part], covers: [], withdrawn: [] };
  const opened = new FileStore(':memory:', JSON.stringify(manifest));
  t.after(() => opened.close());
  if (load) opened.add(data);
  return { opened, data };
}
const ids = (rows: FoundBook[]) => rows.map((b) => b.id);

test('the first list comes first, and a book in two lists is shown once', (t) => {
  const shelves = new Shelves();
  const [a, b] = [store(t, large).opened, store(t, small).opened];
  shelves.arrange([
    { key: 'a', store: a },
    { key: 'b', store: b },
  ]);
  const all = [0, 60, 120].map((offset) => shelves.search({ offset }));
  assert.deepEqual(new Set(all.map((page) => page.total)), new Set([133]));
  const rows = all.flatMap((page) => page.rows);
  assert.deepEqual(ids(rows), [...large.map((x) => x.id), 'small0', comic.id, 'small1']);
  assert.deepEqual([rows[3].title, rows[3].list, rows[3].lists], ['Large 3', 'a', ['a', 'b']]);
  assert.deepEqual(rows[4].lists, ['a']);
  assert.deepEqual(rows[131].files, comic.files);

  shelves.arrange([
    { key: 'b', store: b },
    { key: 'a', store: a },
  ]);
  const swapped = shelves.search({});
  assert.deepEqual(ids(swapped.rows).slice(0, 6), ['small0', 'large3', comic.id, 'small1', 'large0', 'large1']);
  assert.deepEqual([swapped.rows[1].title, swapped.rows[1].lists, swapped.total], ['Large 3, better described', ['b', 'a'], 133]);
  assert.equal(shelves.search({ text: 'large 3' }).total, 11);
  // One list alone shows all of its own books.
  assert.equal(shelves.search({ list: 'a' }).total, 130);
  assert.equal(shelves.get('a', 4)?.title, 'Large 3');

  shelves.arrange([{ key: 'a', store: a }]);
  assert.equal(shelves.search({}).total, 130);
  assert.deepEqual(shelves.search({}).rows[3].lists, ['a']);
});

test('lists are merged in every order, page by page', (t) => {
  const shelves = new Shelves();
  shelves.arrange([
    { key: 'a', store: store(t, large).opened },
    { key: 'b', store: store(t, small).opened },
  ]);
  for (const order of ['new', 'old', 'title', 'author'] as const) {
    const rows = [0, 60, 120].flatMap((offset) => shelves.search({ order, offset }).rows);
    assert.equal(new Set(ids(rows)).size, 133, order);
  }
  assert.deepEqual(ids(shelves.search({ order: 'new' }).rows).slice(0, 2), ['small0', 'large129']);
  assert.equal(shelves.search({ order: 'title' }).rows[0].id, comic.id);
});

test('the best matches come first, and lists take turns', (t) => {
  const plants = make('plants', 'On the popular names of plants, with the origin of each species', 1870, ['pdf'], 'R. Prior');
  const about = make('about', 'A key to the origin of species', 1900, ['pdf'], 'Ann Author');
  const darwin = make('darwin', 'On the origin of species', 1871, ['pdf'], 'Charles Darwin');
  const own = make('own', 'The Origin of Species: a first edition', 1859, ['pdf'], 'Charles Darwin');
  const shelves = new Shelves();
  shelves.arrange([
    { key: 'a', store: store(t, [plants, about, darwin, make('darwin2', 'Origin of species', 1880, ['pdf'], 'Charles Darwin')]).opened },
    { key: 'b', store: store(t, [own]).opened },
  ]);
  const found = shelves.search({ text: 'origin of spec' });
  assert.deepEqual([ids(found.rows), found.total], [['darwin', 'own', 'darwin2', 'about', 'plants'], 5]);
  // Without their accents, and by the author's name.
  assert.deepEqual(ids(shelves.search({ text: 'charles dárwin' }).rows), ['darwin', 'own', 'darwin2']);
  assert.deepEqual(ids(shelves.search({ text: 'origin of species', order: 'old' }).rows)[0], 'own');
  // A whole name comes before the start of a longer one.
  assert.deepEqual([rankOf('walden', { title: 'Walden', author: 'Henry David Thoreau' }), rankOf('walden', { title: 'Genom Canada', author: 'P. Waldenström' })], [0, 1]);
});

test('a search with many matches shows each one once, page by page', (t) => {
  const many = Array.from({ length: 700 }, (_, i) => make('many' + i, i % 7 ? `A tale of ${i}` : `Tale ${i}`, 1900));
  const shelves = new Shelves();
  shelves.arrange([
    { key: 'a', store: store(t, many).opened },
    { key: 'b', store: store(t, [...many.slice(0, 40), ...Array.from({ length: 330 }, (_, i) => make('more' + i, `Tale more ${i}`, 1900))]).opened },
  ]);
  const pages = Array.from({ length: 18 }, (_, i) => shelves.search({ text: 'tale', offset: i * 60 }));
  assert.deepEqual(new Set(pages.map((page) => page.total)), new Set([1030]));
  assert.equal(pages.slice(0, 17).every((page) => page.rows.length === 60), true); // prettier-ignore
  assert.equal(new Set(pages.flatMap((page) => ids(page.rows))).size, 1030);
});

test('filters by format and counts across lists', (t) => {
  const shelves = new Shelves();
  shelves.arrange([
    { key: 'a', store: store(t, large).opened },
    { key: 'b', store: store(t, small).opened },
  ]);
  assert.deepEqual(ids(shelves.search({ format: 'cbz' }).rows), [comic.id]);
  // The first list's description counts: there, book 3 has no EPUB.
  assert.deepEqual(ids(shelves.search({ format: 'epub' }).rows), ['small0']);
  assert.deepEqual(new Map(shelves.facet('format', {})), new Map<string | number, number>([['epub', 1], ['pdf', 131], ['text', 131], ['cbz', 1]])); // prettier-ignore
  assert.deepEqual(shelves.facet('author', {}), [['Ann Author', 133]]);
  assert.deepEqual(shelves.facet('period', {}), [[0, 101], [1, 30], [3, 1]]); // prettier-ignore
  assert.deepEqual(shelves.facet('period', { list: 'b' }), [[0, 2], [3, 1]]); // prettier-ignore
});

test('a list that is still loading joins the others part by part', (t) => {
  const shelves = new Shelves();
  const late = store(t, small, false);
  shelves.arrange([
    { key: 'b', store: late.opened },
    { key: 'a', store: store(t, large).opened },
  ]);
  assert.equal(shelves.search({}).total, 130);
  late.opened.add(late.data);
  assert.equal(shelves.search({}).total, 133);
  assert.equal(shelves.search({}).rows[1].title, 'Large 3, better described');
});

test('files of other torrents survive a round trip, and unsafe ones are refused', () => {
  assert.deepEqual(decodePart(encodePart([comic, large[0]]), 2), [comic, large[0]]);
  const files = comic.files ?? [];
  const wrong: Partial<Book>[] = [
    { id: 'item' },
    { id: btih + '.0' },
    { formats: ['pdf'] },
    { formats: [], files: [] },
    ...['../a.cbz', '/a.cbz', 'a//b.cbz', 'a/./b.cbz', 'a\\b.cbz', '.hidden/a.cbz', 'a.pdf', 'a\u202e.cbz', 'C:a.cbz', ' a.cbz'].map((path) => ({
      files: [{ ...files[0], path }],
    })),
  ];
  for (const change of wrong) assert.equal(validBook({ ...comic, ...change }), false, JSON.stringify(change));
  assert.equal(validBook({ ...large[0], id: btih }), false);
});

test('links to the archive’s picture only for books it scanned, and not for a notice', () => {
  assert.equal(pictureAt('emma00aust'), 'https://archive.org/cors/emma00aust/__ia_thumb.jpg');
  for (const id of ['', 'a..b', '../x', 'a/b', 'a?b', 'a'.repeat(40), 'a'.repeat(40) + '.12', 'emma00austgoog']) assert.equal(pictureAt(id), undefined, id);
});
test('covers are packed in order, and only pictures come out', () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]);
  const pack = encodePack([jpeg, undefined, new TextEncoder().encode('<svg onload="x">'), jpeg]);
  assert.deepEqual(decodePack(pack, { count: 4 }), [jpeg, undefined, undefined, jpeg]);
  assert.equal(imageType(jpeg), 'image/jpeg');
  assert.throws(() => decodePack(pack, { count: 3 }));
  assert.throws(() => decodePack(pack.slice(0, -1), { count: 4 }));
  const packs = [{ sha256: '', bytes: 1, first: 1, count: 60 }, { sha256: '', bytes: 1, first: 61, count: 60 }]; // prettier-ignore
  assert.deepEqual([packFor(packs, 60)?.first, packFor(packs, 61)?.first, packFor(packs, 121)], [1, 61, undefined]);
});
