import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { readTalk } from '../src/talk.ts';
import type { Thread } from '../src/talk.ts';

// Signed public test posts, recorded earlier from two separate communities.
const groups = JSON.parse(readFileSync(new URL('../../cross-app/example/discussion.json', import.meta.url), 'utf8')) as {
  key: string;
  posts: Thread[];
}[];
const read = async (change = (threads: Thread[]) => threads) => (await Promise.all(groups.map(({ key, posts }) => readTalk(key, change(structuredClone(posts)))))).flat();

test('recorded messages reach only the editions they cite', async () => {
  const messages = await read();
  assert.ok(messages.length >= 3);
  for (const m of messages) {
    assert.ok(m.about.length && m.about.every((id) => /^gutenberg:\d+$/.test(id)));
    assert.match(m.author, /^12D3KooW/);
  }
  assert.ok(messages.some((m) => m.cid !== m.thread && m.about.length === 2));
});
test('changed text, a wrong community and a wrong thread are dropped', async () => {
  const altered = await read((threads) => threads.map((t) => ({ ...t, raw: t.raw.replace('ebooks/', 'ebooks/1'), replies: [] })));
  assert.deepEqual(altered, []);
  assert.deepEqual(await readTalk(groups[0].key, groups[1].posts), []);
  const all = groups.flatMap((g) => g.posts);
  const swapped = await readTalk(groups[0].key, [{ ...groups[0].posts[0], replies: all.filter((p) => p.replies.length).flatMap((p) => p.replies) }]);
  const own = new Set(groups[0].posts[0].replies.map((r) => r.cid));
  assert.ok(swapped.every((m) => m.cid === m.thread || own.has(m.cid)));
});
