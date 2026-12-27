import assert from 'node:assert/strict';
import test from 'node:test';
import { editions, includeCached, latest, matchingSwarm } from '../src/catalogue.ts';
import type { CatalogueBook, Index } from '../src/catalogue.ts';
import { connection } from '../src/bitsocial.ts';

const book: CatalogueBook = {
  pg: 46,
  title: 'Carol',
  author: 'Dickens',
  year: 1843,
  bytes: 100,
  sha256: 'a',
  v1: '1',
  v2: '2',
  torrent: '',
  routers: [61000],
};
const index: Index = {
  author: 'one',
  timestamp: 1,
  head: { schema: 'peoples-archive/index/1', name: 'Library', revision: 1, cid: 'example', bytes: 100, sha256: 'example', count: 1 },
  books: [book],
  status: 'verified',
  record: { post: 'first', directory: 'local', raw: '' },
};
const missing: Index = { ...index, books: [], status: 'unavailable' };

test('a matching, unavailable snapshot remains searchable with a cache label', () => {
  const results = includeCached([missing], [index]);
  assert.equal(results[0].status, 'cached');
  assert.equal(editions(results)[0].title, book.title);
  assert.equal(index.status, 'verified');
});
test('a removed, changed or invalid announcement never inherits an older result', () => {
  assert.deepEqual(includeCached([], [index]), []);
  const changes: Partial<Index>[] = [
    { status: 'invalid' },
    { status: 'conflict' },
    { author: 'another' },
    { record: { ...index.record, post: 'other' } },
    { record: { ...index.record, directory: 'another' } },
  ];
  for (const item of changes) {
    assert.equal(editions(includeCached([{ ...missing, ...item }], [index])).length, 0);
  }
});
test('a fork blocks the ambiguous revision and an unambiguous successor replaces it', () => {
  const fork = { ...index, head: { ...index.head, sha256: 'other' } };
  const next = { ...index, head: { ...index.head, revision: 2 } };
  assert.equal(latest([index, fork])[0].status, 'conflict');
  assert.deepEqual(latest([index, fork, next]), [next]);
  assert.deepEqual(latest([next, index, fork]), [next]);
});
test('sharing uses current routing only for a matching edition, file and swarm', () => {
  const update = { ...book, routers: [63000] };
  assert.deepEqual(matchingSwarm([{ ...index, books: [update] }], book)?.routers, [63000]);
  for (const change of [{ v1: 'wrong' }, { v2: 'wrong' }, { sha256: 'wrong' }, { pg: 12 }, { year: 1900 }]) {
    assert.equal(matchingSwarm([index], { ...book, ...change }), undefined);
  }
});
test('disallow remote, unauthenticated or malformed node addresses', () => {
  const directory = '12D3KooWAVVyVbXH12bgUGJf8WUEonAn9QES5A3K7sAtA2KNUHF1';
  const token = 'z'.repeat(48);
  for (const rpc of ['ws://127.0.0.1:8080/', 'ws://127.0.0.1:99999/' + token, 'ws://example.org:8080/' + token, 'ws://127.0.0.1@other:80/' + token]) {
    assert.throws(() => connection({ rpc, directory }));
  }
  const options = { directory, rpc: 'ws://127.0.0.1:23456/' + token };
  assert.deepEqual(connection(options), options);
});
