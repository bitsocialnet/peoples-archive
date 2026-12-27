// Offline, read-only view over original PKC records, never a factual vote on an edition.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateIdentity, verifyDiscussionReply, verifyHubPost } from '../protocol/records.ts';
import { citation } from './citation.ts';

export type Edition = { pg: number; title: string; author: string; year: number; sha256: string; bytes: number };
export type Wire = {
  communityPublicKey: string;
  depth: number;
  parentCid?: string;
  postCid?: string;
  title?: unknown;
  content?: string;
  link?: string;
  spoiler?: boolean;
  nsfw?: boolean;
  crosspost?: unknown;
  gallery?: unknown;
  pseudonymityMode?: string;
};
type Raw = { cid: string; raw: string };
export type Thread = Raw & { replies: Raw[] };
export type Group = { key: string; posts: Thread[] };
export type Capture = { cid: string; community: string; original: Wire | null; link?: string; title?: string; content?: string };
export type Note = {
  pg: number;
  cid: string;
  community: string;
  title: string;
  content: string;
  thread: string | null;
  parentPg: number | null;
  alias: boolean;
};

export { citation };
export const catalogue = readFileSync(new URL('../handoff/example/editions.jsonl', import.meta.url), 'utf8')
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line) as Edition);

// Only immutable originals from this trial. Do not recover text from search snippets.
// Indexer row order, host claims, query hits and display names are not evidence.
function indexRows(records: Capture[]): Group[] {
  const groups = new Map<string, Group>();
  const posts = new Map<string, Thread>();
  const originals = records.map(({ cid, community, original }) => {
    assert.ok(original && original.communityPublicKey === community, 'missing or misplaced original');
    return { cid, community, original };
  });
  for (const { cid, community, original } of originals) {
    if (original.depth !== 0) continue;
    const group = groups.get(community) ?? { key: community, posts: [] };
    groups.set(community, group);
    const post = { cid, raw: JSON.stringify(original), replies: [] };
    group.posts.push(post);
    posts.set(cid, post);
  }
  for (const { cid, original } of originals) {
    if (original.depth === 0) continue;
    const root = posts.get(original.parentCid ?? '');
    assert.ok(root, 'missing parent');
    root.replies.push({ cid, raw: JSON.stringify(original) });
  }
  return [...groups.values()];
}

export async function read(input: Group[] | { records: Capture[] }): Promise<Note[]> {
  const groups = Array.isArray(input) ? input : indexRows(input.records);
  const notes = new Map<string, Note>();
  const add = (record: Raw, key: string, thread?: Raw) => {
    assert.match(record.cid, /^Qm[1-9A-HJ-NP-Za-km-z]{44}$/);
    const wire = JSON.parse(record.raw) as Wire;
    const { title } = wire;
    assert.ok(title === undefined || typeof title === 'string', 'unsupported title');
    const pg = citation(wire);
    if (pg === null || !catalogue.some((row) => row.pg === pg)) return;
    if (wire.spoiler || wire.nsfw || wire.crosspost || wire.gallery) return;
    notes.set(record.cid, {
      pg,
      cid: record.cid,
      community: key,
      title: title ?? '',
      content: wire.content ?? '',
      thread: thread?.cid ?? null,
      parentPg: thread ? citation(JSON.parse(thread.raw) as Wire) : null,
      alias: wire.pseudonymityMode === 'per-post',
    });
  };
  for (const { key, posts } of groups) {
    validateIdentity(key);
    for (const post of posts) {
      const root = await verifyHubPost(post.raw, post.cid, key);
      const wire = JSON.parse(post.raw) as Wire;
      assert.ok(!root.release && !wire.postCid && !wire.parentCid, 'expected a plain top-level post');
      add(post, key);
      for (const reply of post.replies) {
        await verifyDiscussionReply(reply.raw, reply.cid, { community: key, postCid: post.cid });
        add(reply, key, post);
      }
    }
  }
  return [...notes.values()].sort((a, b) => a.pg - b.pg || Number(!!a.thread) - Number(!!b.thread) || (a.cid < b.cid ? -1 : a.cid > b.cid ? 1 : 0));
}

if (import.meta.main) {
  const json = process.argv[2] ?? new URL('example/indexer.json', import.meta.url);
  const notes = await read(JSON.parse(readFileSync(json === '-' ? 0 : json, 'utf8')) as Group[] | { records: Capture[] });
  if (json === '-') process.stdout.write(JSON.stringify(notes));
  else
    for (const note of notes) {
      const row = catalogue.find((book) => book.pg === note.pg);
      const parent = note.thread ? 'reply in #' + note.parentPg : 'post';
      console.log(row?.title, row?.year, '· #' + row?.pg, '·', parent, '·', note.cid);
      console.log(' ', note.title || note.content);
    }
}
