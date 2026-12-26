// A read-only experiment. Given one community, find its posts and one named neighbour.
// The harness only runs this on a private swarm. Following arbitrary links needs reader consent.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { harvestComment } from '../../bitsocial-discovery/src/harvest.ts';
import {
  verifyHubPost,
  verifyDiscussionReply,
  validateIdentity,
} from '../../modelswarm/src/lib/discussion-client-protocol.ts';
import { readDiscussionReplies } from '../../modelswarm/src/lib/discussion-snapshot.ts';

const sdk = createRequire(resolve(process.env.PKC_ROOT ?? '../gitcommons', 'package.json'));
const { default: PKC } = sdk('@pkcprotocol/pkc-js');
const { rpc, start } = JSON.parse(readFileSync(0, 'utf8'));
assert.match(rpc, /^ws:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{48}$/);
const node = await PKC({ pkcRpcClientsOptions: [rpc], noData: true });
const fail = (e) => console.error('PKC', e.code || e.name);
node.on('error', fail);
async function update(resource) {
  resource.on('error', fail);
  await resource.update();
  for (let i = 0; i < 100 && !resource.updatedAt; i++) await delay(150);
  assert.ok(resource.updatedAt, 'no current record');
}
const fetchRecord = async (cid) => (await node.fetchCid({ cid })).content;
const visible = (row) => !row.deleted && !row.removed && !row.pendingApproval && row.approved !== false;
async function thread(community, entry) {
  const postCid = entry.cid;
  const raw = await fetchRecord(postCid);
  const post = await verifyHubPost(raw, postCid, community);
  const observed = await node.createComment({ cid: postCid });
  try {
    await update(observed);
    // This test deals only with original, unedited discussion.
    if (!visible(observed) || observed.edit || post.release) return null;
    const replies = observed.replies;
    const records = new Map();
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
    return { cid: postCid, raw, replies: snapshot.replies.map((r) => ({ cid: r.cid, raw: records.get(r.cid) })) };
  } finally {
    await observed.stop();
  }
}
async function scan(key) {
  validateIdentity(key);
  const source = await node.createCommunity({ publicKey: key });
  try {
    await update(source);
    const feed = source.posts;
    const page =
      feed.pages?.new ?? (feed.pageCids?.new ? await feed.getPage({ cid: feed.pageCids.new }) : feed.pages?.hot);
    assert.ok(page && !page.nextCid && page.comments.length > 0, 'expected a complete small page');
    const posts = [];
    for (const entry of page.comments.filter(visible)) {
      const row = await thread(key, entry);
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
