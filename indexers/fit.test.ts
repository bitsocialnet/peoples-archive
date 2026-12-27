import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fitOf } from './fit.ts';

test('a community says what it is for, by its settings first and its posts second', () => {
  const kind = (...given: Parameters<typeof fitOf>) => fitOf(...given).kind;
  assert.equal(kind({ suggested: { uiType: 'books' } }, 40, 0), 'made');
  assert.equal(kind({ suggested: { uiType: 'author' } }, 4, 4), 'other');
  assert.equal(kind({ suggested: { uiType: 'imageboard' } }, 0, 0), 'other');
  assert.equal(kind({}, 6, 3), 'made');
  assert.equal(kind({}, 60, 1), 'unknown');
  assert.equal(kind({}, 9, 0), 'unknown');
  assert.equal(kind({}, 10, 0), 'other');
  assert.equal(kind({}, 0, 0), 'unknown');
  assert.equal(kind({ features: { requirePostLinkIsMedia: true } }, 0, 0), 'other');
});

test('what works differently is said, whatever the community is for', () => {
  assert.deepEqual(fitOf({}, 1, 1).notes, []);
  const { kind, notes, rules } = fitOf(
    { suggested: { uiType: 'books' }, features: { pseudonymityMode: 'per-post', requirePostLink: true, requirePostFlairs: true }, challenges: [{ pendingApproval: true }], rules: [' Old books only ', '', 'x'.repeat(500)] }, // prettier-ignore
    0,
    0,
  );
  assert.equal(kind, 'made');
  assert.equal(notes.length, 4);
  assert.deepEqual([rules[0], rules.length, rules[1].length], ['Old books only', 2, 300]);
});
