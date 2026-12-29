import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openMe } from '../src/web/me.ts';

// Tabs that share what is saved, but don't hear from each other.
function browser() {
  let disk: string | undefined;
  const files: string[] = [];
  return {
    saved: () => (disk ? (JSON.parse(disk) as { name: string; key: string; kept: boolean }) : null),
    files,
    tab: () =>
      openMe({
        saved: disk,
        change: (next) => Promise.resolve((disk = next(disk))),
        changed: () => {},
        saveAs: (data) => void data.text().then((text) => files.push(text)),
      }),
  };
}

test('a name that two tabs change stays with its own key', async () => {
  const { tab, saved } = browser();
  const [first, second] = [tab(), tab()];
  assert.ok(await first.actions.create('Ada'));
  const { key } = first.view()!;
  // The second one doesn't know about that key, and still doesn't replace it.
  assert.ok(await second.actions.create('Grace'));
  assert.deepEqual(saved()?.key, key);
  assert.deepEqual(second.view(), { key, name: 'Grace', kept: false });
  assert.ok(await first.actions.confirm());
  assert.deepEqual(first.view(), { key, name: 'Grace', kept: true });
  assert.equal(await second.actions.create('Emmy'), false);
  assert.ok(await second.actions.rename('Emmy'));
  assert.deepEqual(second.view(), { key, name: 'Emmy', kept: true });
});
test('only the key that was saved as a file counts as saved', async () => {
  const { tab, saved } = browser();
  const first = tab();
  await first.actions.create('Ada');
  const second = tab();
  assert.ok(await second.actions.remove());
  await second.actions.create('Grace');
  const { key } = second.view()!;
  assert.notEqual(first.view()!.key, key);
  // The first one still shows the old key, so what its reader saved is not this one.
  assert.equal(await first.actions.confirm(), false);
  assert.deepEqual(first.view(), { key, name: 'Grace', kept: false });
  assert.equal(saved()?.kept, false);
});
test('a name that was removed in one tab doesn’t come back from another', async () => {
  const { tab, saved } = browser();
  const first = tab();
  await first.actions.create('Ada');
  await first.actions.confirm();
  const [second, third] = [tab(), tab()];
  assert.ok(await first.actions.remove());
  assert.equal(await second.actions.rename('Ada L.'), false);
  assert.equal(second.view(), null);
  assert.equal(saved(), null);
  assert.ok(await third.actions.remove());
});
