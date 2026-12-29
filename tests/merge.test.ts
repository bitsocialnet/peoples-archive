// What stays when two tabs change the same setting.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { merge } from '../src/lib/merge.ts';

const list = (key: string, more: object = {}) => ({ key, on: true, ...more });

test('a list keeps what each tab added, removed and changed', () => {
  const base = [list('archive'), list('gutenberg'), list('old')];
  const mine = [list('archive', { on: false }), list('gutenberg'), list('mine')];
  const theirs = [list('archive', { manifest: 'new' }), list('gutenberg'), list('old'), list('theirs')];
  assert.deepEqual(merge(base, mine, theirs), [list('archive', { on: false, manifest: 'new' }), list('gutenberg'), list('theirs'), list('mine')]);
  // What one of them removed stays away, also when the other changed it.
  assert.deepEqual(merge([list('old')], [], [list('old', { manifest: 'new' })]), []);
  assert.deepEqual(merge([list('old')], [list('old', { manifest: 'new' })], []), []);
});
test('an order that somebody chose stays', () => {
  const [a, b, c] = ['a', 'b', 'c'].map((key) => list(key));
  assert.deepEqual(merge([a, b], [b, a], [a, b, c]), [b, a, c]);
  assert.deepEqual(merge([a, b], [a, b, c], [b, a]), [b, a, c]);
});
test('messages, rooms and nested settings are kept apart by their names', () => {
  const message = (cid: string) => ({ cid, text: cid });
  const base = { rooms: [{ key: 'one' }], heard: { one: { at: 1, messages: [message('x')] } }, mine: [] };
  const mine = { rooms: [{ key: 'one' }, { key: 'two' }], heard: { one: { at: 2, messages: [message('x'), message('y')] }, two: { at: 1 } }, mine: [message('y')] };
  const theirs = { ...base, rooms: [{ key: 'one' }, { key: 'three' }], mine: [message('z')] };
  assert.deepEqual(merge(base, mine, theirs), {
    rooms: [{ key: 'one' }, { key: 'three' }, { key: 'two' }],
    heard: mine.heard,
    mine: [message('z'), message('y')],
  });
});
test('without anything in common, both count, and otherwise the last one does', () => {
  assert.deepEqual(merge(undefined, [list('a'), list('b')], [list('a'), list('c')]), [list('a'), list('c'), list('b')]);
  assert.deepEqual(merge({ at: 1 }, { at: 2 }, { at: 3 }), { at: 2 });
  assert.deepEqual(merge([1], [2], [3]), [2]);
  assert.deepEqual(merge([], [list('a'), list('a')], [list('b')]), [list('a'), list('a')]);
});
test('votes and addresses that each tab added all stay', () => {
  const vote = (signature: string) => ({ criteriaCid: 'same', voter: 'same', signature });
  const slot = (votes: string[], addresses: string[]) => ({ votes: { books: votes.map(vote) }, subscriptions: { books: { subscribedAddresses: addresses } } });
  assert.deepEqual(
    merge(slot(['a'], ['one', 'old']), slot(['a', 'c'], ['one', 'three']), slot(['a', 'b'], ['one', 'old', 'two'])),
    slot(['a', 'b', 'c'], ['one', 'two', 'three']),
  );
  // Also when nobody had voted there before.
  assert.deepEqual(merge({ votes: {} }, { votes: { books: [vote('c')] } }, { votes: { books: [vote('b')] } }), { votes: { books: [vote('b'), vote('c')] } });
});
test('servers that one tab took out stay out when the other changes something else', () => {
  const standard = { routers: ['r1', 'r2'], trackers: ['t'], node: '' };
  assert.deepEqual(merge(standard, { ...standard, node: 'wss://mine' }, { ...standard, routers: ['own'] }), { routers: ['own'], trackers: ['t'], node: 'wss://mine' });
});
test('of something with a revision, the newest one stays whole', () => {
  const [base, third, fourth] = [2, 3, 4].map((revision) => ({
    revision,
    updatedAt: revision,
    communities: [{ address: 'a' + revision }],
    ...(revision === 3 && { about: 'new' }),
  }));
  assert.deepEqual(merge({ books: base }, { books: third }, { books: fourth }), { books: fourth });
  assert.deepEqual(merge({ books: base }, { books: fourth }, { books: third }), { books: fourth });
});
test('something that took the place of another stays where that was', () => {
  const [old, archive, off, made] = [{ key: 'old' }, { key: 'archive', on: true }, { key: 'archive', on: false }, { key: 'made' }];
  assert.deepEqual(merge([old, archive], [made, archive], [old, off]), [made, off]);
  assert.deepEqual(merge([old, archive], [old, off], [made, archive]), [made, off]);
  assert.deepEqual(merge([old, archive], [old, archive, made], [old, archive, { key: 'their' }]), [old, archive, { key: 'their' }, made]);
});
