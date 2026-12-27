import assert from 'node:assert/strict';
import { test } from 'node:test';
import { People } from '../desktop/src/people.ts';
import { lastSeen } from '../src/lib/format.ts';
import { MAX_NAME, isProfile, toProfile } from './profile.ts';

const own = { author: { publicKey: 'ada' }, timestamp: 5 };
const page = (comments: unknown[]) => ({ posts: { pages: { hot: { comments } } } }) as Pick<Parameters<typeof toProfile>[0], 'posts'>;

test('a profile shows only what its owner wrote and left standing', () => {
  const { notes, name, about, seen } = toProfile({
    publicKey: 'ada',
    title: ' Ada ' + 'a'.repeat(100),
    updatedAt: 9,
    ...page([
      { ...own, cid: '1', content: ' hello ' },
      { ...own, cid: '2', title: 'A title', content: 'and text' },
      { ...own, cid: '3', content: 'gone', deleted: true },
      { ...own, cid: '4', content: 'gone', removed: true },
      { ...own, cid: '5' },
      { ...own, cid: '6', content: 'forged', author: { publicKey: 'eve' } },
      { ...own, cid: '7', timestamp: 8, crosspost: { comment: { title: 'Posted elsewhere' } } },
    ]),
  });
  assert.deepEqual(notes, [
    { cid: '7', text: 'Posted elsewhere', at: 8 },
    { cid: '1', text: 'hello', at: 5 },
    { cid: '2', text: 'A title\n\nand text', at: 5 },
  ]);
  assert.deepEqual([name.length, about, seen], [MAX_NAME, '', 9]);
  assert.deepEqual([isProfile({ suggested: { uiType: 'author' }, ...page([]) }), isProfile(page([]))], [true, false]);
});

test('when a profile was last online', () => {
  const now = 1_798_400_000;
  const ago = (hours: number) => lastSeen(now - hours * 3600, now);
  assert.deepEqual(
    [0.5, 1, 47, 48, 24 * 59, 24 * 400].map(ago),
    ['Online within the last hour', 'Last online 1 hour ago', 'Last online 47 hours ago', 'Last online 2 days ago', 'Last online 59 days ago', 'Last online 22 Nov 2025'], // prettier-ignore
  );
});

test('a saved key is found in its file, and in nothing else', () => {
  const key = Buffer.alloc(32, 7).toString('base64');
  assert.equal(People.keyIn(`Name: Ada\r\nKey: ${key}\r\n\r\nKeep it safe.`), key);
  assert.equal(People.keyIn(`Key: ${key.slice(4)}\n`), undefined);
  assert.equal(People.keyIn('Name: Key: ' + key), undefined);
});
