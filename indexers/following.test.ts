import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { BUILT_IN, SCHEMA, encodePart } from '../catalogue/format.ts';
import type { Book } from '../catalogue/format.ts';
import { Following, keyOf, newest } from './following.ts';
import type { Community, Posted } from './network.ts';
import { POST, fromBase64, getPart, isPlace, manifestOf, readPost, sha256, toBase64 } from './post.ts';

const book: Book = { id: 'item1', title: 'Emma', author: 'Jane Austen', volume: '', year: 1816, language: 'eng', btih: 'a'.repeat(40), formats: ['epub', 'text'] };
const packed = (books: Book[]) => new Uint8Array(gzipSync(encodePart(books)));
const post = (name: string, books = [book]) =>
  JSON.stringify({ schema: POST, name, about: '', created: '2026-12-27', count: books.length, list: toBase64(packed(books)) });
const posted = (cid: string, content: string, timestamp = 1000, author = 'author1'): Posted => ({ cid, content, timestamp, author });
const community = (posts: Posted[], more: Partial<Community> = {}): Community => ({
  messages: [],
  writing: [],
  key: 'home',
  title: 'Home',
  posts,
  complete: true,
  fit: { kind: 'unknown', why: '', notes: [], rules: [] },
  ...more,
});
// A busy computer takes longer than a moment to check a list.
const settle = async (following: Following) => {
  do await new Promise((resolve) => setTimeout(resolve, 5));
  while (following.view().some((list) => list.checking));
};

function reader(state: { now: Community; standing: 'posted' | 'removed'; offline?: boolean }, saved?: string) {
  let kept = saved;
  const following = new Following({
    builtIn: { manifest: JSON.stringify({ schema: SCHEMA, name: 'Built in', about: '', created: '2026-12-27', rights: null, count: 1, parts: [{ sha256: 'b'.repeat(64), bytes: 1, count: 1 }], covers: [], withdrawn: [] }), base: 'catalogue/' }, // prettier-ignore
    network: () => ({
      community: () => (state.offline ? Promise.reject(Error('timeout')) : Promise.resolve(state.now)),
      standing: () => Promise.resolve(state.standing),
      text: () => Promise.reject(Error('timeout')),
    }),
    save: (text) => {
      kept = text;
    },
    changed: () => {},
  });
  following.load(saved);
  return { following, saved: () => kept };
}
const keys = (f: Following) => f.lists().flatMap((l) => (l.on ? l.key : []));

test('a post holds a short list, and says no more than the list does', async () => {
  const short = readPost(post('Austen'));
  assert.ok(short.list !== undefined);
  const manifest = await manifestOf(short);
  const part = await getPart(short, JSON.parse(manifest) as never, 0, { text: () => Promise.reject(Error()) });
  assert.deepEqual(part, packed([book]));
  assert.deepEqual(fromBase64(toBase64(part)), part);
  const wrong = [
    'null',
    '[]',
    JSON.stringify({ ...JSON.parse(post('A')), extra: 1 }),
    JSON.stringify({ ...JSON.parse(post('A')), list: '<b>' }),
    JSON.stringify({ schema: POST, name: 'A', about: '', created: '2026-12-27', count: 1, sha256: 'a'.repeat(64), bytes: 10, at: ['http://example.org/'] }),
    JSON.stringify({ schema: POST, name: 'A', about: '', created: '2026-12-27', count: 1, sha256: 'a'.repeat(64), bytes: 10, at: [] }),
    ' '.repeat(40_000),
  ];
  for (const text of wrong) assert.throws(() => readPost(text), Error, text.slice(0, 80));
  assert.deepEqual(
    [
      'https://example.org/lists/',
      'https://u:p@example.org/',
      'https://example.org/list',
      'ipfs:QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG',
      'ipfs:../x',
      'data:text/plain,x',
    ].map(isPlace),
    [true, false, false, true, false, false],
  );
});

test('the newest post by the same author with the same name wins', () => {
  const lists = newest([
    posted('c1', post('Austen'), 1000),
    posted('c2', post('Austen'), 2000),
    posted('c3', post('Austen'), 1500, 'author2'),
    posted('c4', post('Comics'), 1200),
    posted('c5', 'hello'),
    posted('c6', post('Austen'), 9e9),
  ]);
  assert.deepEqual(lists.map((l) => l.cid), ['c2', 'c3', 'c4']); // prettier-ignore
});

test('a post that its author changed is newer than one from before that', () => {
  const [first] = newest([{ ...posted('c1', post('Austen'), 1000), edited: 3000 }, posted('c2', post('Austen'), 2000)]);
  assert.deepEqual([first.cid, first.timestamp], ['c1', 1000]);
});

test('lists can be added, ordered, turned off and removed, the built-in one too', async () => {
  const state = { now: community([posted('c1', post('Austen'))]), standing: 'posted' as const };
  const { following, saved } = reader(state);
  const key = keyOf('author1', 'Austen');
  assert.equal(following.add(key), false);
  const offer = await following.look('home');
  assert.deepEqual([offer.title, offer.lists.length, offer.lists[0].known], ['Home', 1, false]);
  assert.equal(following.add(key), true);
  // A second click is no mistake, and adds nothing.
  assert.equal(following.add(key), true);
  await settle(following);
  assert.deepEqual(keys(following), [BUILT_IN, key]);
  assert.equal(following.move(key, 0), true);
  assert.deepEqual(keys(following), [key, BUILT_IN]);
  assert.equal(following.move(key, 2), false);
  following.turn(BUILT_IN, false);
  assert.deepEqual(keys(following), [key]);
  following.drop(BUILT_IN);
  assert.deepEqual(
    following.suggestions().map((s) => [s.key, s.manifest.name]),
    [[BUILT_IN, 'Built in']],
  );
  // The same after a restart, without any connection.
  const again = reader({ ...state, offline: true }, saved()).following;
  assert.deepEqual(keys(again), [key]);
  await again.check();
  assert.deepEqual(keys(again), [key]);
  assert.equal(again.add(BUILT_IN), true);
  assert.deepEqual(keys(again), [key, BUILT_IN]);
});

test('a list that was made here says when its books are gone from this device', async () => {
  const { following } = reader({ now: community([]), standing: 'posted' });
  const added = await following.addLocal(await manifestOf(readPost(post('Mine')) as Parameters<typeof manifestOf>[0]), 'c'.repeat(64));
  assert.ok(added.ok);
  await assert.rejects(following.part(added.key, 0), /^Error: network$/);
});

test('follows new versions, and drops a list whose post was taken back', async () => {
  const state: Parameters<typeof reader>[0] = { now: community([posted('c1', post('Austen'))]), standing: 'posted' };
  const { following } = reader(state);
  await following.look('home');
  const key = keyOf('author1', 'Austen');
  following.add(key);
  await settle(following);
  const before = following.lists()[1].manifest;
  state.now = community([posted('c2', post('Austen', [{ ...book, title: 'Persuasion' }]), 2000)]);
  await following.check();
  const after = following.lists()[1].manifest;
  assert.notEqual(after, before);
  // The same post, with something else in it.
  const changed = { ...posted('c2', post('Austen'), 2000), edited: 3000 };
  state.now = community([changed]);
  await following.check();
  const edited = following.lists()[1].manifest;
  assert.notEqual(edited, after);
  // A node that has not heard of the change answers with the older text.
  state.now = community([posted('c2', post('Austen', [{ ...book, title: 'Persuasion' }]), 2000)]);
  await following.check();
  assert.equal(following.lists()[1].manifest, edited);
  // Buried under other posts, but still there.
  state.now = community([], { complete: false });
  await following.check();
  assert.equal(following.lists()[1].manifest, edited);
  state.standing = 'removed';
  await following.check();
  assert.deepEqual(keys(following), [BUILT_IN]);
  assert.equal(following.view()[1].problem, 'gone');
});

test('a hosted list is taken only with the right bytes', async (t) => {
  const { fetch } = globalThis;
  t.after(() => {
    globalThis.fetch = fetch;
  });
  const part = packed([book]);
  const manifest = JSON.stringify({ schema: SCHEMA, name: 'Hosted', about: '', created: '2026-12-27', rights: null, count: 1, parts: [{ sha256: await sha256(part), bytes: part.length, count: 1 }], covers: [], withdrawn: [] }); // prettier-ignore
  const content = JSON.stringify({ schema: POST, name: 'Hosted', about: '', created: '2026-12-27', count: 1, sha256: await sha256(manifest), bytes: manifest.length, at: ['https://bad.example/', 'https://good.example/'] }); // prettier-ignore
  const asked: string[] = [];
  let isGood = false;
  globalThis.fetch = (input) => {
    const url = String(input as string);
    asked.push(url);
    const good = isGood && url.startsWith('https://good.example/');
    if (url.endsWith('manifest.json')) return Promise.resolve(new Response(good ? manifest : manifest.replace('Hosted', 'Stolen')));
    return Promise.resolve(new Response(good ? part : new Uint8Array(part.length)));
  };
  const { following } = reader({ now: community([posted('c1', content)]), standing: 'posted' });
  await following.look('home');
  const key = keyOf('author1', 'Hosted');
  following.add(key);
  await settle(following);
  assert.equal(following.view()[1].problem, 'integrity');
  assert.deepEqual(keys(following), [BUILT_IN]);
  isGood = true;
  await following.check();
  assert.deepEqual(keys(following), [BUILT_IN, key]);
  assert.deepEqual(await following.part(key, 0), part);
  assert.ok(asked.every((url) => !url.includes('?')));
});
