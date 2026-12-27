// Expects only a community key and a local RPC URL on stdin.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import type { Connection } from './client.ts';
import { discover } from '../src/bitsocial.ts';
import { editions, restore, readHead, withSnapshot } from '../src/catalogue.ts';

const config = JSON.parse(readFileSync(0, 'utf8')) as Connection;
const { indexes, rejected, talk } = await discover(config);
for (const index of indexes) console.log(index.head.name, index.status, index.author, index.books.length);
assert.equal(indexes.length, 3);
assert.equal(new Set(indexes.map((i) => i.author)).size, 3);
assert.equal(rejected, 0);
assert.deepEqual(
  indexes.map((x) => x.status),
  ['unavailable', 'verified', 'verified'],
);
const rows = editions(indexes);
assert.equal(rows.length, 3);
assert.equal(rows.find((b) => b.year === 1818)?.sources.length, 2);
// A reply that cites another edition shows up under both, still in its thread.
const about = (pg: number) => talk.filter((m) => m.about.includes('gutenberg:' + pg)).map((m) => m.alias);
assert.deepEqual(about(41445), ['Trial reader 1', 'Trial reader 2']);
assert.deepEqual(about(42324), ['Trial reader 2']);
assert.deepEqual(about(46), ['Trial reader 3']);
assert.equal(new Set(talk.map((m) => m.author)).size, 3);
const [question, answer] = talk.filter((m) => m.about.includes('gutenberg:41445'));
assert.equal(answer.thread, question.cid);
const index = indexes[1];
const { record } = index;
assert.ok(record.snapshot && indexes[2].record.snapshot);
assert.deepEqual((await restore(record)).books, index.books);
await assert.rejects(readHead(record.directory, { ...record, raw: record.raw.replace('Northstar', 'Stolen') }));
await assert.rejects(withSnapshot(index, record.snapshot.replace('1831', '1888')));
await assert.rejects(withSnapshot(index, indexes[2].record.snapshot));
console.log('Discovery and tamper checks passed');
