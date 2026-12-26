import { verifyDiscussionReply, verifyHubPost } from '../../../modelswarm/src/lib/discussion-client-protocol.ts';
import { citation } from '../../cross-app/citation.mjs';

const MAX_THREADS = 64;
const MAX_REPLIES = 200;
const listed = ({ commentUpdate: u }) =>
  !(u.removed || u.deleted || u.pendingApproval || u.edit || u.spoiler || u.nsfw);
const plain = (wire) => !(wire.spoiler || wire.nsfw || wire.crosspost || wire.gallery);

// The replies a community page already carries. No further request is made for them.
function answers({ commentUpdate: u }) {
  const pages = u.replies?.pages ?? {};
  const page = pages.new ?? pages.best ?? Object.values(pages)[0];
  return (Array.isArray(page?.comments) ? page.comments : []).filter(listed);
}
export const cites = (post) =>
  listed(post) && [post, ...answers(post)].some(({ comment }) => citation(comment) !== null);
export const thread = (post) => ({
  cid: post.commentUpdate.cid,
  raw: JSON.stringify(post.comment),
  replies: answers(post).map((r) => ({ cid: r.commentUpdate.cid, raw: JSON.stringify(r.comment) })),
});

// An author picks this name, so the interface always shows the key next to it.
function alias(wire) {
  const name = wire.author?.displayName;
  return typeof name === 'string' && name.length <= 60 && !/[\p{Cc}\p{Cf}\p{Cs}]/u.test(name)
    ? name.trim()
    : '';
}

// Verify each original record, then attach a message to an edition only through
// an exact citation, its own or that of the post it answers.
export async function readTalk(community, threads) {
  const latest = Date.now() / 1000 + 300;
  const messages = [];
  let left = MAX_REPLIES;
  for (const { cid, raw, replies } of threads.slice(0, MAX_THREADS)) {
    const root = await verifyHubPost(raw, cid, community).catch(() => null);
    const wire = root && JSON.parse(raw);
    if (!root || root.release || root.timestamp > latest || !plain(wire)) continue;
    const about = citation(wire);
    const title = root.title ?? '';
    messages.push({
      cid,
      thread: cid,
      about: about === null ? [] : [about],
      author: root.author,
      alias: alias(wire),
      title,
      text: root.text ?? '',
      timestamp: root.timestamp,
    });
    for (const reply of replies.slice(0, left)) {
      const target = { community, postCid: cid };
      const checked = await verifyDiscussionReply(reply.raw, reply.cid, target).catch(() => null);
      const answer = checked && JSON.parse(reply.raw);
      if (!checked || checked.timestamp > latest || !plain(answer)) continue;
      left--;
      const own = citation(answer);
      messages.push({
        cid: reply.cid,
        thread: cid,
        about: [...new Set([about, own])].filter((pg) => pg !== null),
        author: checked.author,
        alias: alias(answer),
        title,
        text: checked.text,
        timestamp: checked.timestamp,
      });
    }
  }
  return messages.filter((m) => m.about.length).sort((a, b) => a.timestamp - b.timestamp);
}
