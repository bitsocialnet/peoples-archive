// What people wrote about books in a community, from the pages it publishes.
// Whoever read those pages has already checked the signature of every post.
import type { Message } from '../src/bridge.ts';
import { subjectOf } from './about.ts';

// The part of a post or a reply that is used here.
export type Comment = {
  cid: string;
  parentCid?: string;
  title?: string;
  content?: string;
  link?: string;
  timestamp: number;
  author: { publicKey: string; displayName?: string };
  removed?: boolean;
  deleted?: boolean;
  pendingApproval?: boolean;
  spoiler?: boolean;
  nsfw?: boolean;
  replies?: { pages?: Record<string, { comments: Comment[] } | undefined> };
};
export const MAX_TEXT = 4000;
const MAX_DEPTH = 12;
// From one post with all its replies, and from one community.
const MAX_REPLIES = 200;
export const MAX_MESSAGES = 500;
export const MAX_LETTERS = 400_000;

// Marks that turn text around could make a message look like something else.
const readable = (text: unknown, most: number) =>
  typeof text === 'string'
    ? text
        .replace(/[\p{Cc}\p{Cs}\u202A-\u202E\u2066-\u2069]/gu, (c) => (c === '\n' ? c : ' '))
        .trim()
        .slice(0, most)
    : '';
const oneLine = (text: unknown, most: number) => readable(text, most).replace(/\s+/g, ' ');
const isShown = (c: Comment) => !(c.removed || c.deleted || c.pendingApproval || c.spoiler || c.nsfw);
// The app names a torrent on a line of its own, for lack of a page to link to.
const withoutMagnet = (text: string) => text.replace(/(?:^|\n+)magnet:\?xt=urn:btih:\S+$/, '').trimEnd();

// A post and its replies, oldest first. A reply is about the book that its post is about, and the one it names itself.
export function messagesIn(post: Comment, community: string, now = Date.now() / 1000): Message[] {
  if (!isShown(post)) return [];
  const subject = subjectOf(post);
  const messages: Message[] = [];
  const add = (comment: Comment, depth: number) => {
    if (messages.length > MAX_REPLIES || depth > MAX_DEPTH) return;
    const about = [...new Set([subject, depth ? subjectOf(comment) : undefined])].filter((id) => id !== undefined);
    const text = withoutMagnet(readable(comment.content, MAX_TEXT));
    if (isShown(comment) && about.length && comment.timestamp <= now + 300 && (text || !depth))
      messages.push({
        cid: comment.cid,
        thread: post.cid,
        ...(depth > 1 && comment.parentCid && { parent: comment.parentCid }),
        community,
        about,
        author: comment.author.publicKey,
        alias: oneLine(comment.author.displayName, 60),
        title: oneLine(post.title, 300),
        text,
        timestamp: comment.timestamp,
      });
    const pages = comment.replies?.pages ?? {};
    for (const reply of (pages.new ?? pages.best ?? Object.values(pages)[0])?.comments ?? []) add(reply, depth + 1);
  };
  add(post, 0);
  return messages.sort((a, b) => a.timestamp - b.timestamp);
}
