// A read-only experiment. Given one community, find its posts and one named neighbour.
// The harness only runs this on a private swarm. Following arbitrary links needs reader consent.
import assert from 'node:assert/strict';
import { connect, input, update } from '../protocol/publish.ts';
import { validateIdentity, verifyDiscussionReply, verifyHubPost } from '../protocol/records.ts';
import { readDiscussionReplies } from '../protocol/replies.ts';
import { harvestComment } from './discovery/harvest.ts';
import type { Thread } from './reader.ts';

type Listed = { cid: string; deleted?: boolean; removed?: boolean; pendingApproval?: boolean; approved?: boolean };
const { rpc, start } = input<{ rpc: string; start: string }>();
const node = await connect(rpc);
const fetchRecord = async (cid: string) => (await node.fetchCid({ cid })).content;
const visible = (row: Omit<Listed, 'cid'>) => !row.deleted && !row.removed && !row.pendingApproval && row.approved !== false;
async function thread(community: string, postCid: string): Promise<Thread | null> {
  const raw = await fetchRecord(postCid);
  const post = await verifyHubPost(raw, postCid, community);
  const observed = await node.createComment({ cid: postCid });
  try {
    await update(observed, 'no current record');
    // This test deals only with original, unedited discussion.
    if (!visible(observed) || observed.edit || post.release) return null;
    const replies = observed.replies;
    const records = new Map<string, string>();
    const snapshot = await readDiscussionReplies({
      pages: replies.pages,
      pageCids: replies.pageCids,
      childCount: observed.childCount ?? (observed.replyCount === 0 ? 0 : undefined),
      getPage: (cid, signal) => replies.getPage({ cid, abortSignal: signal }),
      fetchRecord: async (cid) => {
        const data = await fetchRecord(cid);
        records.set(cid, data);
        return data;
      },
      verifyReply: (data, cid) => verifyDiscussionReply(data, cid, { community, postCid }),
      signal: AbortSignal.timeout(16000),
      timeoutMs: 14000,
    });
    assert.ok(!snapshot.truncated, 'partial reply scan');
    return { cid: postCid, raw, replies: snapshot.replies.map((r) => ({ cid: r.cid, raw: records.get(r.cid) ?? '' })) };
  } finally {
    await observed.stop();
  }
}
async function scan(key: string) {
  validateIdentity(key);
  const source = await node.createCommunity({ publicKey: key });
  try {
    await update(source, 'no current record');
    const feed = source.posts;
    const page = feed.pages?.new ?? (feed.pageCids?.new ? await feed.getPage({ cid: feed.pageCids.new }) : feed.pages?.hot);
    assert.ok(page && !page.nextCid && page.comments.length > 0, 'expected a complete small page');
    const posts: Thread[] = [];
    for (const entry of page.comments.filter(visible)) {
      const row = await thread(key, entry.cid);
      if (row) posts.push(row);
    }
    return { key, posts };
  } finally {
    await source.stop();
  }
}
try {
  const one = await scan(start);
  const mentions = new Set(one.posts.flatMap((post) => [...harvestComment(JSON.parse(post.raw)).mentions]));
  const next = [...mentions].filter((k) => k !== start && k.startsWith('12D3KooW'));
  assert.equal(next.length, 1, 'expected one direct public-key mention');
  const two = await scan(next[0]);
  process.stdout.write(JSON.stringify([one, two]));
} finally {
  await node.destroy();
}
