import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SharedSource } from '../src/bridge.ts';
import { inOrder } from '../src/lib/shared.ts';
import type { Posted } from './network.ts';
import { POST, toBase64 } from './post.ts';
import { Shared } from './shared.ts';

const posted = (name: string, timestamp: number, more: Partial<Posted> = {}): Posted => ({
  cid: name + timestamp,
  content: JSON.stringify({ schema: POST, name, about: 'Maps', created: '2026-12-30', count: 3, list: toBase64(new Uint8Array(3)) }),
  timestamp,
  author: 'anna',
  ...more,
});
const names = (sources: readonly SharedSource[]) => sources.map((s) => s.name);

test('shows what each community has now, with its votes and replies', () => {
  const shared = new Shared();
  shared.hear({ key: 'home', title: 'Home', posts: [posted('Maps', 1000, { votes: 3, replies: 2, alias: 'Anna', edited: 2000 }), posted('Old', 900)] });
  shared.hear({ key: 'quiet', title: 'Quiet', voting: false, posts: [posted('Maps', 1000, { author: 'ben' })] });
  assert.deepEqual(
    shared.view().map((s) => [s.key, s.votes, s.replies, s.alias, s.edited, s.voting]),
    [
      ['anna/Maps', 3, 2, 'Anna', 2000, true],
      ['anna/Old', 0, 0, '', undefined, true],
      ['ben/Maps', 0, 0, '', undefined, false],
    ],
  );
  // A moderator removed one.
  shared.hear({ key: 'home', title: 'Home', posts: [posted('Old', 900)] });
  assert.deepEqual([shared.communityOf('anna/Maps'), shared.communityOf('anna/Old')], [undefined, 'home']);
});

test('keeps old ones with many votes, and only so many of the others', () => {
  const shared = new Shared();
  const posts = Array.from({ length: 200 }, (_, i) => posted('Source ' + i, 1000 + i, { votes: i === 3 ? 50 : 0 }));
  shared.hear({ key: 'home', title: 'Home', posts });
  assert.equal(shared.view().length, 60);
  assert.ok(shared.view().some((s) => s.name === 'Source 3'));
});

test('the newest come first, or those with the most votes, and nothing is there twice', () => {
  const source = (name: string, timestamp: number, votes: number, community = 'home'): SharedSource => ({
    key: 'anna/' + name, cid: name + community, name, about: '', count: 1, author: 'anna', alias: '', timestamp, votes, voted: false, voting: true, replies: 0, community, title: community }); // prettier-ignore
  const all = [source('A', 3, 0), source('B', 2, 7), source('B', 4, 1, 'other'), source('C', 1, 2)];
  assert.deepEqual(names(inOrder(all, 'new')), ['A', 'B', 'C']);
  assert.deepEqual(names(inOrder(all, 'top')), ['B', 'C', 'A']);
  assert.equal(inOrder(all, 'new')[1].community, 'home');
});
