import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Synced } from '../src/lib/synced.ts';
import type { Disk } from '../src/lib/synced.ts';

type Uses = Record<string, boolean>;
// Tabs that share what is saved. Reading and writing take a moment, and writing can fail.
function browser(saved?: Uses) {
  let disk = saved && JSON.stringify(saved);
  let failures = 0;
  const moment = () => new Promise((resolve) => setTimeout(resolve, 2));
  const shared: Disk = {
    read: async () => {
      await moment();
      return disk;
    },
    change: async (next) => {
      await moment();
      const value = next(disk);
      if (failures > 0) {
        failures--;
        throw Error('disk');
      }
      disk = value;
      await moment();
      return value;
    },
  };
  return {
    fail: (times: number) => (failures = times),
    saved: () => JSON.parse(disk ?? 'null') as Uses,
    tab: (first: Uses = saved ?? {}) => {
      const tab = { uses: { ...first } };
      const synced = new Synced({ text: () => JSON.stringify(tab.uses), load: (text) => (tab.uses = JSON.parse(text) as Uses) }, shared);
      return {
        uses: () => tab.uses,
        // Gives whether it was saved.
        set: (change: Uses) => {
          Object.assign(tab.uses, change);
          return synced.save().then(
            () => true,
            () => false,
          );
        },
        remove: (name: string) => {
          delete tab.uses[name];
          return synced.save();
        },
        catchUp: () => synced.catchUp(),
      };
    },
  };
}

test('two tabs that save at once both keep what the other did', async () => {
  const { tab, saved } = browser({ a: true, b: true });
  const [first, second] = [tab(), tab()];
  await Promise.all([first.set({ c: true }), second.remove('a'), first.set({ b: false })]);
  await Promise.all([first.catchUp(), second.catchUp()]);
  for (const uses of [saved(), first.uses(), second.uses()]) assert.deepEqual(uses, { b: false, c: true });
});
test('a change that could not be saved goes along with the next one', async () => {
  const { tab, saved, fail } = browser({ a: true });
  const only = tab();
  fail(1);
  assert.deepEqual(await Promise.all([only.set({ b: true }), only.set({ c: true })]), [false, true]);
  assert.deepEqual(saved(), { a: true, b: true, c: true });
  assert.deepEqual(only.uses(), saved());
});
test('a change that could not be saved stays when another tab saves', async () => {
  const { tab, saved, fail } = browser({ a: true });
  const [first, second] = [tab(), tab()];
  fail(1);
  assert.equal(await first.set({ b: true }), false);
  await second.set({ c: true });
  await first.catchUp();
  assert.deepEqual(first.uses(), { a: true, b: true, c: true });
  assert.deepEqual(saved(), { a: true, c: true });
  await first.set({ d: true });
  assert.deepEqual(saved(), { a: true, b: true, c: true, d: true });
});
test('what changes while a tab saves or catches up stays', async () => {
  const { tab, saved } = browser({ a: true });
  const [first, second] = [tab(), tab()];
  await second.set({ b: true });
  const catching = first.catchUp();
  const last = first.set({ c: true });
  await catching;
  assert.deepEqual(first.uses(), { a: true, b: true, c: true });
  await last;
  assert.deepEqual(saved(), { a: true, b: true, c: true });
});
test('what the app starts with is not a change', async () => {
  const { tab, saved } = browser();
  const [first, second] = [tab({ a: true, b: true }), tab({ a: true, b: true })];
  await first.remove('a');
  await second.set({ c: true });
  assert.deepEqual(saved(), { b: true, c: true });
});
test('the last thing done in a tab counts, also when it only undoes the one before', async () => {
  const { tab, saved } = browser({ a: true });
  const [first, second] = [tab(), tab()];
  await second.set({ a: false });
  // Off and on again, while what the other tab saved is still coming in.
  await Promise.all([first.catchUp(), first.set({ a: false }), first.set({ a: true })]);
  assert.deepEqual(first.uses(), { a: true });
  assert.deepEqual(saved(), { a: true });
});
test('changes that could not be saved for a while all go along once it works again', async () => {
  const { tab, saved, fail } = browser({ a: true, b: true });
  const [first, second] = [tab(), tab()];
  fail(3);
  await first.set({ c: true });
  await first.catchUp();
  await first.set({ a: false });
  await first.remove('b').catch(() => {});
  await second.set({ d: true });
  await first.catchUp();
  assert.deepEqual(first.uses(), { a: false, c: true, d: true });
  await first.set({ e: true });
  assert.deepEqual(saved(), { a: false, c: true, d: true, e: true });
  assert.deepEqual(first.uses(), saved());
});
