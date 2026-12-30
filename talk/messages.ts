// What people wrote in a community, from the pages it publishes.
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
  flairs?: { text?: string }[];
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
export const oneLine = (text: unknown, most: number) => readable(text, most).replace(/\s+/g, ' ');
const isShown = (c: Comment) => !(c.removed || c.deleted || c.pendingApproval || c.spoiler || c.nsfw);
// The app names a torrent on a line of its own, for lack of a page to link to.
const withoutMagnet = (text: string) => text.replace(/(?:^|\n+)magnet:\?xt=urn:btih:\S+$/, '').trimEnd();

function flairOf(comment: Comment): string | undefined {
  if (!Array.isArray(comment.flairs)) return undefined;
  for (const item of comment.flairs) {
    const label = oneLine(item?.text, 40);
    if (label) return label;
  }
  return undefined;
}

function safeHttpsLink(url: unknown): string | undefined {
  if (typeof url !== 'string') return undefined;
  const trimmed = url.trim().slice(0, 500);
  if (!trimmed || !URL.canParse(trimmed)) return undefined;
  const parsed = new URL(trimmed);
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return undefined;
  return trimmed;
}

// A post and its replies, oldest first, restricted to posts linked to a specific archive item.
// A reply is about the item that its post is about, and any item it names itself.
export function messagesIn(post: Comment, community: string, now = Date.now() / 1000): Message[] {
  if (!isShown(post)) return [];
  const subject = subjectOf(post);
  const flair = flairOf(post);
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
        ...(depth === 0 && flair && { flair }),
        timestamp: comment.timestamp,
      });
    const pages = comment.replies?.pages ?? {};
    for (const reply of (pages.new ?? pages.best ?? Object.values(pages)[0])?.comments ?? []) add(reply, depth + 1);
  };
  add(post, 0);
  return messages.sort((a, b) => a.timestamp - b.timestamp);
}

// Any non-indexer forum post and its replies, oldest first (both general discussions and item-linked threads).
export const topicsIn = (post: Comment, community: string, now?: number): Message[] => threadIn(post, community, now);
// A post that shares a source, and what people say about it. The post itself is for the app to read.
export const sourceIn = (post: Comment, community: string, { name, about }: { name: string; about: string }, now?: number): Message[] =>
  threadIn({ ...post, title: name, content: about, link: undefined }, community, now, true);

function threadIn(post: Comment, community: string, now = Date.now() / 1000, isSource = false): Message[] {
  if (!isShown(post)) return [];
  const title = oneLine(post.title, 300);
  const rootText = withoutMagnet(readable(post.content, MAX_TEXT));
  if (!title && !rootText) return [];
  const subject = isSource ? undefined : subjectOf(post);
  const flair = flairOf(post);
  const link = safeHttpsLink(post.link);
  const items: Message[] = [];
  const add = (comment: Comment, depth: number) => {
    if (items.length > MAX_REPLIES || depth > MAX_DEPTH) return;
    const about = [...new Set([subject, depth ? subjectOf(comment) : undefined])].filter((id) => id !== undefined);
    const text = withoutMagnet(readable(comment.content, MAX_TEXT));
    if (isShown(comment) && comment.timestamp <= now + 300 && (text || !depth))
      items.push({
        cid: comment.cid,
        thread: post.cid,
        ...(depth > 1 && comment.parentCid && { parent: comment.parentCid }),
        community,
        about,
        author: comment.author.publicKey,
        alias: oneLine(comment.author.displayName, 60),
        title,
        text,
        ...(depth === 0 && flair && { flair }),
        ...(depth === 0 && link && { link }),
        ...(isSource && { source: true as const }),
        timestamp: comment.timestamp,
      });
    const pages = comment.replies?.pages ?? {};
    for (const reply of (pages.new ?? pages.best ?? Object.values(pages)[0])?.comments ?? []) add(reply, depth + 1);
  };
  add(post, 0);
  return items.sort((a, b) => a.timestamp - b.timestamp);
}
