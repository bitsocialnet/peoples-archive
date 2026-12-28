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
  assert.deepEqual(merge({ at: ['x'] }, { at: ['y'] }, { at: ['z'] }), { at: ['y'] });
  assert.deepEqual(merge([1], [2], [3]), [2]);
  assert.deepEqual(merge([], [list('a'), list('a')], [list('b')]), [list('a'), list('a')]);
});
