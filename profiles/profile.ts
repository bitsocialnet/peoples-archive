// A profile is an ordinary Bitsocial community, set up so that only its owner
// can post, and whose address is the key its owner signs with. BSIP-14 says how.
// This reads one, and does not depend on where it came from.

export type Note = { cid: string; text: string; at: number };
export type Profile = {
  key: string;
  name: string;
  about: string;
  notes: Note[];
  // When its owner's node last signed it, in seconds. A node that is on does so every few minutes.
  seen: number;
};
export const MAX_NAME = 60;
export const MAX_ABOUT = 500;
export const MAX_NOTE = 4000;
export const KIND = 'author';

type Entry = {
  cid: string;
  content?: string;
  title?: string;
  timestamp: number;
  removed?: boolean;
  deleted?: boolean;
  author: { publicKey: string };
  crosspost?: { comment: { title?: string; content?: string } };
};
export type Community = {
  publicKey?: string;
  title?: string;
  description?: string;
  updatedAt?: number;
  suggested?: { uiType?: string };
  posts: { pages: Record<string, { comments: Entry[] } | undefined> };
};
const text = (v: unknown, most: number) => (typeof v === 'string' ? v.trim().slice(0, most) : '');

export const isProfile = (community: Community): boolean => community.suggested?.uiType === KIND;
export function toProfile(community: Community): Profile {
  const key = community.publicKey ?? '';
  const page = community.posts.pages.new ?? Object.values(community.posts.pages)[0];
  const notes: Note[] = [];
  for (const { cid, title, content, timestamp, removed, deleted, author, crosspost } of page?.comments ?? []) {
    // A node could show other people's posts here. Only the owner's own are the owner's.
    if (removed || deleted || author.publicKey !== key) continue;
    const said = [title ?? crosspost?.comment.title, content ?? crosspost?.comment.content].map((v) => text(v, MAX_NOTE)).filter(Boolean);
    if (said.length) notes.push({ cid, text: said.join('\n\n'), at: timestamp });
  }
  // The first page is often in another order.
  notes.sort((a, b) => b.at - a.at);
  return { key, name: text(community.title, MAX_NAME), about: text(community.description, MAX_ABOUT), notes, seen: community.updatedAt ?? 0 };
}
