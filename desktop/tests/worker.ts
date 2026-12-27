import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync, mkdtempSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { discover } from '../src/bitsocial.ts';
import { editions, sha } from '../src/catalogue.ts';
import { Library } from '../src/library.ts';
import type { Report } from '../src/library.ts';
import type { Connection } from './client.ts';

const config = JSON.parse(readFileSync(0, 'utf8')) as Connection;
const temp = mkdtempSync(join(realpathSync(tmpdir()), 'pa-worker-'));
const runtime = resolve(process.argv[2]);
try {
  const { indexes } = await discover(config);
  const lib = new Library(temp, runtime);
  assert.deepEqual(await lib.load(), []);
  const edition = editions(indexes).find((x) => x.pg === 42324);
  const source = indexes.find((x) => x.author === edition?.sources[0].key);
  const row = source?.books.find((x) => x.pg === 42324);
  assert.ok(edition && source && row);
  const controller = new AbortController();
  const report: Report = ({ event }) => console.log(event);
  for (const [key, value] of [
    ['v2', 'f'.repeat(64)],
    ['v1', '0'.repeat(40)],
    ['bytes', 300],
    ['torrent', 'AAAA'],
    ['routers', [0]],
    ['routers', []],
  ] as const) {
    const changed = { ...row, [key]: value };
    const index = { ...source, books: [changed] };
    await assert.rejects(lib.download(index, editions([index])[0].id, report, controller.signal), /integrity/);
    assert.deepEqual(readdirSync(lib.books), []);
  }
  lib.remember(indexes);
  const stats = await lib.download(source, edition.id, report, controller.signal);
  const { bytes, path } = lib.open(edition.id);
  console.log('Downloaded', stats, 'sha256', sha(bytes));
  assert.equal(sha(bytes), 'a94b1be5cf19ad0b9965577b86f683f8ee898bb8b0effe964bbd7421cd80abb5');
  const second = new Library(temp, runtime);
  assert.equal((await second.load()).length, 2);
  assert.equal(second.rows().length, 1);
  assert.deepEqual(second.open(edition.id).bytes, bytes);
  const seed = await lib.seed(
    edition.id,
    ({ peer }) => {
      assert.match(peer ?? '', /^127\.0\.0\.1:\d+$/);
      controller.abort();
    },
    controller.signal,
  );
  assert.equal(seed.downloaded, 0);
  writeFileSync(path, 'tampered');
  assert.throws(() => lib.open(edition.id));
  const third = new Library(temp, runtime);
  await third.load();
  assert.equal(third.damaged, 1);
  assert.equal(third.rows().length, 0);
  assert.deepEqual(readdirSync(temp).sort(), ['books', 'catalogue.json']);
  console.log('Passed metadata rejection, private transfer, restart, sharing lifecycle and file tamper checks');
} finally {
  rmSync(temp, { recursive: true, force: true });
}
