// A profile is an ordinary Bitsocial community, set up so that only its owner
// can post, and whose address is the key its owner signs with. BSIP-14 says how.
// This reads one, and does not depend on where it came from.

import { isTime } from '../src/lib/format.ts';

export type Note = { cid: string; text: string; at: number };
export type Profile = {
  key: string;
  name: string;
  about: string;
  notes: Note[];
  // Where its owner keeps a picture of themselves, if they named a place.
  picture: string;
  // When it was made, and when its owner's node last signed it, in seconds. A node that is on does so every few minutes.
  since: number;
  seen: number;
};
// What its owner says about themselves.
export type About = Pick<Profile, 'name' | 'about' | 'picture'>;
export const MAX_NAME = 60;
export const MAX_ABOUT = 500;
export const MAX_NOTE = 4000;
const KIND = 'author';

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
  createdAt?: number;
  updatedAt?: number;
  suggested?: { uiType?: string; avatarUrl?: string };
  posts: { pages: Record<string, { comments: Entry[] } | undefined> };
};
const text = (v: unknown, most: number) => (typeof v === 'string' ? v.trim().slice(0, most) : '');
// Whoever has the picture sees who looks at it, so at least nobody else on the way does.
function pictureIn(v: unknown): string {
  const typed = text(v, 501);
  const url = typed.length <= 500 && URL.canParse(typed) ? new URL(typed) : undefined;
  return url?.protocol === 'https:' && !url.username && !url.password ? url.href : '';
}
export const readAbout = (v: unknown): About => {
  const { name, about, picture } = (v ?? {}) as Record<string, unknown>;
  return { name: text(typeof name === 'string' ? name.replace(/\s+/g, ' ') : '', MAX_NAME), about: text(about, MAX_ABOUT), picture: pictureIn(picture) };
};
// A node may make a limited number of free profiles a day. This is when it makes more, in seconds, if that is what went wrong.
export function fullUntil(error: unknown): number | undefined {
  const { limit, retryAt } = (error as { data?: Record<string, unknown> } | undefined)?.data ?? {};
  return limit === 'newFreeCommunitiesPerDay' && isTime(retryAt) ? retryAt : undefined;
}
// How a node keeps one. Without `open`, it listens to nobody: then its owner can only post through that node itself.
export const said = ({ name, about, picture }: About) => ({
  title: name,
  description: about,
  suggested: { uiType: KIND, ...(picture && { avatarUrl: picture }) },
});
export const rules = (key: string, open: boolean) => ({
  roles: { [key]: { role: 'owner' as const } },
  settings: {
    ...(!open && { disablePubsubChallengeExchange: true }),
    challenges: [{ name: 'fail', options: { error: 'Only the owner can post to this profile.' }, publicOptions: ['error'], exclude: [{ roles: ['owner'] }] }],
    pages: { posts: [{ name: 'new', preloaded: true }], replies: [] },
  },
});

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
  return {
    key,
    ...readAbout({ name: community.title, about: community.description, picture: community.suggested?.avatarUrl }),
    notes,
    since: community.createdAt ?? 0,
    seen: community.updatedAt ?? 0,
  };
}
