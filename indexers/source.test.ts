import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SCHEMA } from '../catalogue/format.ts';
import { fileOf, openTorrent } from '../src/lib/torrent.ts';
import type { Torrent } from '../src/lib/torrent.ts';
import { textOf } from '../src/lib/formats.ts';
import { torrentOf } from './make.ts';
import { booksInFile, openLink } from './source.ts';

const bytes = (text: string) => new TextEncoder().encode(text);
const feed = JSON.stringify({
  metadata: { title: 'A feed' },
  publications: [
    {
      metadata: { title: 'Walden', author: 'Henry David Thoreau', published: '1854', identifier: 'urn:x:walden', language: 'en' },
      links: [{ rel: 'http://opds-spec.org/acquisition/open-access', type: 'application/epub+zip', href: 'https://books.example/walden.epub' }],
    },
  ],
});
const site = (pages: Record<string, string>) =>
  (async (url: unknown) => {
    const page = pages[String(url)];
    return page === undefined ? new Response('', { status: 404 }) : new Response(page);
  }) as unknown as typeof fetch;

test('the app finds out what a link leads to', async () => {
  const manifest = JSON.stringify({ schema: SCHEMA, name: 'A shelf', about: 'Mine', created: '2026-12-28', rights: null, count: 1, parts: [{ sha256: 'b'.repeat(64), bytes: 1, count: 1 }], covers: [], withdrawn: [] }); // prettier-ignore
  const fetcher = site({
    'https://books.example/shelf/manifest.json': manifest,
    'https://books.example/feed.json': feed,
    'https://books.example/page.html': '<p>Hello</p>',
    'https://books.example:8443/feed.json': feed,
  });
  for (const typed of ['books.example/shelf', 'https://books.example/shelf/', ' https://books.example/shelf/manifest.json ']) {
    const opened = await openLink(typed, fetcher);
    assert.ok(opened.kind === 'manifest');
    assert.deepEqual([opened.name, opened.count, opened.baseUrl], ['A shelf', 1, 'https://books.example/shelf/']);
  }
  const listed = await openLink('books.example/feed.json', fetcher);
  assert.ok(listed.kind === 'books');
  assert.deepEqual([listed.name, listed.books.map((b) => b.title)], ['feed', ['Walden']]);
  assert.equal((await openLink('books.example:8443/feed.json', fetcher)).kind, 'books');
  // One book needs no request, and the reader can correct its name.
  assert.deepEqual(await openLink('https://books.example/files/The-Time_Machine.epub', fetcher), {
    kind: 'file',
    url: 'https://books.example/files/The-Time_Machine.epub',
    format: 'epub',
    name: 'The Time Machine',
  });
});
test('the links in a list can start from its own address, and a name can hold anything', async () => {
  const relative = feed.replace('https://books.example/walden.epub', '../files/walden.epub');
  const listed = await openLink('https://books.example/lists/feed.json', site({ 'https://books.example/lists/feed.json': relative }));
  assert.ok(listed.kind === 'books');
  assert.equal(listed.books[0].files?.[0].url, 'https://books.example/files/walden.epub');
  const named = async (typed: string) => {
    const opened = await openLink(typed, site({}));
    return opened.kind === 'file' && opened.name;
  };
  assert.equal(await named('https://books.example/100%_free.pdf'), '100% free');
  assert.equal(await named('https://books.example/Преступление_и_наказание_Достоевский.epub'), 'Преступление и наказание Достоевский');
});
test('a site that sends without end is cut off', async () => {
  let sent = 0;
  const endless = new ReadableStream({
    pull: (controller) => {
      sent += 1;
      controller.enqueue(new Uint8Array(1024 * 1024));
    },
  });
  const opened = await openLink('https://books.example/feed.json', (() => Promise.resolve(new Response(endless))) as unknown as typeof fetch);
  assert.deepEqual(opened, { kind: 'error', reason: 'size' });
  assert.ok(sent < 70, String(sent));
});
test('a link that leads nowhere says why', async () => {
  const reason = async (typed: string, fetcher = site({})) => {
    const opened = await openLink(typed, fetcher);
    return opened.kind === 'error' && opened.reason;
  };
  assert.equal(await reason('magnet:?xt=urn:btmh:1220' + 'a'.repeat(64)), 'magnet');
  assert.equal(await reason('magnet:?xt=urn:btih:' + 'a'.repeat(40)), 'nobody');
  assert.equal(await reason('hello'), 'address');
  assert.equal(await reason('http://books.example/feed.json'), 'address');
  assert.equal(await reason('https://books.example/feed.json'), 'missing');
  assert.equal(await reason('https://books.example/page.html', site({ 'https://books.example/page.html': '<p>Hello</p>' })), 'empty');
  assert.equal(await reason('https://books.example/feed.json', (() => Promise.reject(Error('CORS'))) as unknown as typeof fetch), 'blocked');
});
test('a magnet link gives what the people who share it say, if that is the right torrent', async () => {
  async function* blocks() {
    yield bytes('not really a comic');
  }
  const data = await torrentOf('Comics', [{ path: 'Winsor McCay - Little Nemo (1905).cbz', bytes: 18 }], blocks(), []);
  const torrent = await openTorrent(new Uint8Array(data));
  const asked: string[] = [];
  const ask = async (btih: string) => (asked.push(btih), new Uint8Array(data));
  const link = `magnet:?dn=Comics&xt=urn:btih:${torrent.btih.toUpperCase()}&tr=udp%3A%2F%2Ftracker.example%3A1337`;
  const opened = await openLink(link, site({}), ask);
  assert.ok(opened.kind === 'books');
  assert.deepEqual([opened.name, opened.books.length, opened.books[0].btih, asked], ['Comics', 1, torrent.btih, [torrent.btih]]);
  assert.deepEqual(await openLink('magnet:?xt=urn:btih:' + 'a'.repeat(40), site({}), ask), { kind: 'error', reason: 'nobody' });
  assert.deepEqual(await openLink(link, site({}), () => Promise.reject(Error('timeout'))), { kind: 'error', reason: 'nobody' });
});
test('files are recognised by what is in them', async () => {
  const listed = await booksInFile('my_feed.json', bytes(feed));
  assert.deepEqual([listed.name, listed.books.length], ['my feed', 1]);
  async function* blocks() {
    yield bytes('one two');
  }
  const raw = await torrentOf(
    'Old_books',
    [
      { path: 'Jules Verne - Nautilus (1870).epub', bytes: 3 },
      { path: 'Walden.txt', bytes: 4 },
    ],
    blocks(),
    [],
  );
  // The name of a file proves nothing.
  const shared = await booksInFile('download', new Uint8Array(raw));
  assert.deepEqual(
    [shared.name, shared.books.map((b) => [b.title, b.author, b.year])],
    [
      'Old books',
      [
        ['Nautilus', 'Jules Verne', 1870],
        ['Walden', '', 0],
      ],
    ],
  );
  assert.deepEqual((await booksInFile('notes.txt', bytes('nothing'))).books, []);
  assert.deepEqual((await booksInFile('broken.json', bytes('{"publications": ['))).books, []);
});
test('Gutenberg’s texts are found under its own names, and read in their old encoding', () => {
  const files = ['1342.txt', '1342-8.txt', '1342-0.txt', 'old/1342-0.txt', 'prideandprejudic01342gut_meta.xml'].map((path, i) => ({ path, bytes: 100 + i, offset: 0 }));
  const torrent = { name: 'prideandprejudic01342gut', single: false, files } as unknown as Torrent;
  const book = { id: 'prideandprejudic01342gut', btih: 'a'.repeat(40) };
  assert.equal(fileOf(torrent, book, 'text').path, '1342-0.txt');
  assert.equal(fileOf({ ...torrent, files: torrent.files.slice(0, 2) }, book, 'text').path, '1342-8.txt');
  assert.throws(() => fileOf(torrent, { ...book, id: 'prideprejudice00aust' }, 'text'), /format/);
  assert.equal(textOf(bytes('caf\u00e9')), 'caf\u00e9');
  assert.equal(textOf(new Uint8Array([0x63, 0x61, 0x66, 0xe9])), 'caf\u00e9');
});
