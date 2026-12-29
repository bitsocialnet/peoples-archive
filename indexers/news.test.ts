import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Posted } from './network.ts';
import { News } from './news.ts';
import { POST, toBase64 } from './post.ts';

const shared = (name: string, timestamp = 1000, author = 'anna'): Posted => ({
  cid: author + name + timestamp,
  content: JSON.stringify({ schema: POST, name, about: 'Maps', created: '2026-12-30', count: 3, list: toBase64(new Uint8Array(3)) }),
  timestamp,
  author,
});
function reader(followed: string[], has: string[] = [], saved?: string) {
  const state = { followed, has, saved, saves: 0 };
  const news = new News({
    followed: () => new Set(state.followed),
    has: (key, author) => state.has.includes(key) || author === 'me',
    save: (text) => {
      state.saved = text;
      state.saves++;
    },
  });
  news.load(saved);
  const hear = (...posts: Posted[]) => news.hear({ key: 'home', title: 'Home', posts });
  return { news, state, hear, names: () => news.view().map((source) => source.name) };
}

test('what was there before the reader followed a community is not new, and what comes later is', () => {
  const { news, state, hear, names } = reader([]);
  // Somebody looks into a community, and only then follows it.
  hear(shared('Old'));
  assert.deepEqual(names(), []);
  state.followed = ['home'];
  news.follow();
  hear(shared('Old'), shared('Fresh', 2000));
  assert.deepEqual(news.view(), [{ key: 'anna/Fresh', name: 'Fresh', about: 'Maps', count: 3, author: 'anna', timestamp: 2000, community: 'home', title: 'Home' }]);
  // A newer version of what was there is no new source. The apps take that by themselves, if the reader has it.
  hear(shared('Old', 3000), shared('Fresh', 2000));
  assert.deepEqual(names(), ['Fresh']);
});

test('a source that waited for a moderator is new, though its date is older', () => {
  const { hear, names } = reader(['home']);
  hear(shared('Early', 5000));
  hear(shared('Early', 5000), shared('Waited', 100));
  assert.deepEqual(names(), ['Waited']);
});

test('nothing is new about what the reader has, made, hid, or added and then removed', () => {
  const { news, state, hear, names } = reader(['home']);
  hear();
  const all = [shared('Hidden', 4), shared('Added', 3), shared('Mine', 2, 'me'), shared('Left', 1)];
  hear(...all);
  assert.deepEqual(names(), ['Hidden', 'Added', 'Left']);
  assert.equal(news.hide(['anna/Hidden']), true);
  assert.equal(news.hide(['anna/Hidden']), false);
  state.has = ['anna/Added'];
  assert.deepEqual(names(), ['Left']);
  hear(...all);
  state.has = [];
  hear(...all);
  assert.deepEqual(names(), ['Left']);
  // A node can answer with an older copy of the community, where it isn’t yet.
  hear(shared('Left', 1));
  hear(...all);
  assert.deepEqual(names(), ['Left']);
});

test('what a moderator removed is not pointed out any more', () => {
  const { hear, names } = reader(['home']);
  hear();
  hear(shared('Spam'));
  assert.deepEqual(names(), ['Spam']);
  hear();
  assert.deepEqual(names(), []);
});

test('it is still new after the app was closed, and saves only what changed', () => {
  const first = reader(['home']);
  first.hear();
  first.hear(shared('Fresh'));
  const { saves } = first.state;
  first.hear(shared('Fresh'));
  assert.equal(first.state.saves, saves);
  const later = reader(['home'], [], first.state.saved);
  assert.deepEqual(later.names(), ['Fresh']);
  // Something that can’t be read is left alone.
  assert.deepEqual(reader(['home'], [], '{').names(), []);
});

test('a community that the reader left says nothing, and starts over when followed again', () => {
  const { news, state, hear, names } = reader(['home']);
  hear();
  hear(shared('Fresh'));
  state.followed = [];
  assert.deepEqual(names(), []);
  news.unfollow();
  assert.equal(state.saved, '{}');
  hear(shared('Fresh'), shared('Later'));
  state.followed = ['home'];
  news.follow();
  assert.deepEqual(names(), []);
});
