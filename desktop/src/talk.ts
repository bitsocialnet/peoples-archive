import { citation } from '../../cross-app/citation.ts';
import type { Citing } from '../../cross-app/citation.ts';
import { verifyDiscussionReply, verifyHubPost } from '../../protocol/records.ts';
import type { Message } from '../../src/bridge.ts';

// The parts of a pkc-js community page that are read here. The node is trusted
// to say what a community removed. Everything else is verified below.
type Wire = Citing & { depth?: number; author?: { displayName?: unknown }; spoiler?: boolean; nsfw?: boolean; crosspost?: unknown; gallery?: unknown };
export type Post = {
  comment: Wire;
  commentUpdate: {
    cid: string;
    removed?: boolean;
    deleted?: boolean;
    pendingApproval?: boolean;
    edit?: unknown;
    spoiler?: boolean;
    nsfw?: boolean;
    replies?: { pages?: Record<string, { comments?: Post[] } | undefined> };
  };
};
export type Thread = { cid: string; raw: string; replies: { cid: string; raw: string }[] };

const MAX_THREADS = 64;
const MAX_REPLIES = 200;
const listed = ({ commentUpdate: u }: Post) => !(u.removed || u.deleted || u.pendingApproval || u.edit || u.spoiler || u.nsfw);
const plain = (wire: Wire) => !(wire.spoiler || wire.nsfw || wire.crosspost || wire.gallery);

// The replies a community page already carries. No further request is made for them.
function answers({ commentUpdate: u }: Post): Post[] {
  const pages = u.replies?.pages ?? {};
  const page = pages.new ?? pages.best ?? Object.values(pages)[0];
  return (Array.isArray(page?.comments) ? page.comments : []).filter(listed);
}
export const cites = (post: Post): boolean => listed(post) && [post, ...answers(post)].some(({ comment }) => citation(comment) !== null);
export const thread = (post: Post): Thread => ({
  cid: post.commentUpdate.cid,
  raw: JSON.stringify(post.comment),
  replies: answers(post).map((r) => ({ cid: r.commentUpdate.cid, raw: JSON.stringify(r.comment) })),
});

// An author picks this name, so the interface always shows the key next to it.
function alias(wire: Wire): string {
  const name = wire.author?.displayName;
  return typeof name === 'string' && name.length <= 60 && !/[\p{Cc}\p{Cf}\p{Cs}]/u.test(name) ? name.trim() : '';
}

const named = (editions: (number | null)[]) => [...new Set(editions)].filter((pg) => pg !== null).map((pg) => 'gutenberg:' + pg);

// Verify each original record, then attach a message to an edition only through
// an exact citation, its own or that of the post it answers.
export async function readTalk(community: string, threads: Thread[]): Promise<Message[]> {
  const latest = Date.now() / 1000 + 300;
  const messages: Message[] = [];
  let left = MAX_REPLIES;
  for (const { cid, raw, replies } of threads.slice(0, MAX_THREADS)) {
    const root = await verifyHubPost(raw, cid, community).catch(() => null);
    const wire = JSON.parse(raw) as Wire;
    if (!root || root.release || root.timestamp > latest || !plain(wire)) continue;
    const about = citation(wire);
    const title = root.title ?? '';
    messages.push({
      cid,
      thread: cid,
      community,
      about: named([about]),
      author: root.author,
      alias: alias(wire),
      title,
      text: root.text ?? '',
      timestamp: root.timestamp,
    });
    for (const reply of replies.slice(0, left)) {
      const target = { community, postCid: cid };
      const checked = await verifyDiscussionReply(reply.raw, reply.cid, target).catch(() => null);
      const answer = JSON.parse(reply.raw) as Wire;
      if (!checked || checked.timestamp > latest || !plain(answer)) continue;
      left--;
      const own = citation(answer);
      messages.push({
        cid: reply.cid,
        thread: cid,
        community,
        about: named([about, own]),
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
