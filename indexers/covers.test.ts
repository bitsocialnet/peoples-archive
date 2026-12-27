import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Covers, isItem } from './covers.ts';

const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 1]);
const other = Uint8Array.from([0xff, 0xd8, 0xff, 2]);
type Reply = () => Response | Promise<Response>;
function covers(reply: Reply, packed?: Uint8Array<ArrayBuffer>) {
  const kept = new Map<string, Uint8Array<ArrayBuffer>>();
  const asked: string[] = [];
  const all = new Covers({
    packed: () => Promise.resolve(packed),
    get: (id) => Promise.resolve(kept.get(id)),
    put: (id, data) => Promise.resolve(void kept.set(id, data)),
    fetch: (url) => {
      asked.push(url);
      return Promise.resolve().then(reply);
    },
  });
  return { all, asked, kept };
}
const at = { list: 'archive.org', n: 1 };

test('asks the archive last, once, and only if the reader allows it', async () => {
  const fromPack = covers(() => new Response(jpeg), other);
  assert.equal(await fromPack.all.get('emma00aust', at, true), other);
  assert.deepEqual(fromPack.asked, []);

  const { all, asked } = covers(() => new Response(jpeg));
  assert.equal(await all.get('emma00aust', at, false), undefined);
  assert.deepEqual(asked, []);
  assert.deepEqual(await all.get('emma00aust', at, true), jpeg);
  // From now on it is on the device, whatever the setting says.
  assert.deepEqual(await all.get('emma00aust', at, false), jpeg);
  assert.deepEqual(asked, ['https://archive.org/cors/emma00aust/__ia_thumb.jpg']);
});
test('never asks the archive about other indexers’ books, or for a notice', async () => {
  const { all, asked } = covers(() => new Response(jpeg));
  for (const id of ['a'.repeat(40), 'a'.repeat(40) + '.12', '../x', 'emma00austgoog']) assert.equal(await all.get(id, undefined, true), undefined);
  assert.deepEqual(asked, []);
  assert.deepEqual(['emma00aust', 'a..b', 'b'.repeat(40), 7].map(isItem), [true, false, false, false]);
});
test('takes only pictures, and does not ask twice for a missing one', async () => {
  const { all, asked, kept } = covers(() => new Response('<html>'));
  for (let i = 0; i < 2; i++) assert.equal(await all.get('emma00aust', at, true), undefined);
  assert.deepEqual([asked.length, kept.size], [1, 0]);
  const missing = covers(() => new Response('', { status: 404 }));
  for (let i = 0; i < 2; i++) await missing.all.get('emma00aust', at, true);
  assert.equal(missing.asked.length, 1);
});
test('leaves the archive alone for a while when it is down', async () => {
  const { all, asked } = covers(() => Promise.reject(Error('down')));
  for (let i = 0; i < 9; i++) assert.equal(await all.get('book0' + i, at, true), undefined);
  assert.equal(asked.length, 4);
});
