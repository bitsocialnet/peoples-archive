// Offline, read-only view over original PKC records, never a factual vote on an edition.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  validateIdentity,
  verifyDiscussionReply,
  verifyHubPost,
} from '../../modelswarm/src/lib/discussion-client-protocol.ts';

export const catalogue = readFileSync(new URL('../handoff/example/editions.jsonl', import.meta.url), 'utf8')
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line));

// Narrow pilot. A plain stand-alone URL in text and the link field mean the same thing.
// Never infer a target from a title, year, page label, parent post or address substring.
export function citation({ link, title, content }) {
  const pattern = /^https:\/\/www\.gutenberg\.org\/ebooks\/([1-9]\d{0,8})$/;
  if (link !== undefined && (typeof link !== 'string' || !pattern.test(link))) return null;
  const tokens = [title, content].filter(Boolean).join(' ').split(/\s+/);
  const links = tokens.filter((word) => /https?:/i.test(word)).map((word) => word.replace(/[.,!?]$/, ''));
  if (link) links.push(link);
  const targets = new Set(links.map((url) => pattern.exec(url)?.[1]));
  if (targets.size !== 1 || targets.has(undefined)) return null;
  return Number([...targets][0]);
}

// Only immutable originals from this trial. Do not recover text from search snippets.
// Indexer row order, host claims, query hits and display names are not evidence.
function indexRows(records) {
  const groups = new Map(),
    posts = new Map();
  for (const { cid, community, original } of records) {
    assert.ok(original && original.communityPublicKey === community, 'missing or misplaced original');
    if (original.depth !== 0) continue;
    if (!groups.has(community)) groups.set(community, { key: community, posts: [] });
    const post = { cid, raw: JSON.stringify(original), replies: [] };
    groups.get(community).posts.push(post);
    posts.set(cid, post);
  }
  for (const { cid, original } of records) {
    if (original.depth === 0) continue;
    const root = posts.get(original.parentCid);
    assert.ok(root, 'missing parent');
    root.replies.push({ cid, raw: JSON.stringify(original) });
  }
  return [...groups.values()];
}

export async function read(input) {
  const groups = Array.isArray(input) ? input : indexRows(input.records);
  const notes = new Map();
  const add = (record, key, thread = null) => {
    assert.match(record.cid, /^Qm[1-9A-HJ-NP-Za-km-z]{44}$/);
    const wire = JSON.parse(record.raw);
    assert.ok(wire.title === undefined || typeof wire.title === 'string', 'unsupported title');
    const pg = citation(wire);
    if (!catalogue.some((row) => row.pg === pg)) return;
    if (wire.spoiler || wire.nsfw || wire.crosspost || wire.gallery) return;
    notes.set(record.cid, {
      pg,
      cid: record.cid,
      community: key,
      title: wire.title ?? '',
      content: wire.content ?? '',
      thread: thread?.cid ?? null,
      parentPg: thread ? citation(JSON.parse(thread.raw)) : null,
      alias: wire.pseudonymityMode === 'per-post',
    });
  };
  for (const { key, posts } of groups) {
    validateIdentity(key);
    for (const post of posts) {
      const root = await verifyHubPost(post.raw, post.cid, key);
      const wire = JSON.parse(post.raw);
      assert.ok(!root.release && !wire.postCid && !wire.parentCid, 'expected a plain top-level post');
      add(post, key);
      for (const reply of post.replies) {
        await verifyDiscussionReply(reply.raw, reply.cid, { community: key, postCid: post.cid });
        add(reply, key, post);
      }
    }
  }
  return [...notes.values()].sort(
    (a, b) =>
      a.pg - b.pg || Number(!!a.thread) - Number(!!b.thread) || (a.cid < b.cid ? -1 : a.cid > b.cid ? 1 : 0),
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const json = process.argv[2] ?? new URL('example/indexer.json', import.meta.url);
  const notes = await read(JSON.parse(readFileSync(json === '-' ? 0 : json, 'utf8')));
  if (json === '-') process.stdout.write(JSON.stringify(notes));
  else
    for (const note of notes) {
      const row = catalogue.find((book) => book.pg === note.pg);
      const parent = note.thread ? 'reply in #' + note.parentPg : 'post';
      console.log(row.title, row.year, '· #' + row.pg, '·', parent, '·', note.cid);
      console.log(' ', note.title || note.content);
    }
}
