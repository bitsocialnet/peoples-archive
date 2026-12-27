// Whether a community suits book lists, going only by what it publishes itself:
// its settings and its posts. This informs readers and publishers. It never
// decides whether they may open a community or post in it.

export type Fit = {
  kind: 'made' | 'other' | 'unknown';
  why: string;
  // What works differently from what people here expect.
  notes: string[];
  rules: string[];
};
export type Settings = {
  suggested?: { uiType?: string };
  features?: {
    pseudonymityMode?: string;
    requirePostLink?: boolean;
    requirePostLinkIsMedia?: boolean;
    requirePostFlairs?: boolean;
    requireAuthorFlairs?: boolean;
  };
  challenges?: { pendingApproval?: boolean }[];
  rules?: string[];
};
// How an owner says that a community is for book lists. This is our own proposal, not part of a standard yet.
const KIND = 'books';
const ENOUGH = 10;
const MAX_RULES = 20;

function kindOf({ suggested, features = {} }: Settings, posts: number, lists: number): Pick<Fit, 'kind' | 'why'> {
  const type = suggested?.uiType?.trim().slice(0, 40);
  if (type === KIND) return { kind: 'made', why: 'Its owner set it up for book lists.' };
  if (type === 'author') return { kind: 'other', why: 'This is somebody’s profile.' };
  if (type) return { kind: 'other', why: `Its owner set it up for something else, called “${type}”.` };
  if (lists && lists * 2 >= posts) return { kind: 'made', why: posts === 1 ? 'Its only post is a book list.' : `${lists} of its ${posts} newest posts are book lists.` };
  if (features.requirePostLinkIsMedia) return { kind: 'other', why: 'It’s for pictures, video and sound.' };
  if (!lists && posts >= ENOUGH) return { kind: 'other', why: `None of its ${posts} newest posts is a book list.` };
  return { kind: 'unknown', why: posts ? 'Its settings don’t say, and its posts don’t settle it.' : 'Its settings don’t say, and it has no posts yet.' };
}
// The same for somebody who wants to write a message about a book.
export function writingIn({ features = {}, challenges = [] }: Settings): string[] {
  const notes: string[] = [];
  if (features.requirePostLinkIsMedia) notes.push('It only takes pictures, video and sound, so it will probably refuse this.');
  if (features.requirePostFlairs || features.requireAuthorFlairs) notes.push('It wants a label on every post or author, which this app can’t add yet.');
  if (features.pseudonymityMode) notes.push('It shows another name and key in place of yours.');
  if (challenges.some((c) => c.pendingApproval)) notes.push('A moderator may have to approve a message before others see it.');
  return notes;
}
export function fitOf(settings: Settings, posts: number, lists: number): Fit {
  const { features = {}, challenges = [], rules = [] } = settings;
  const notes: string[] = [];
  if (features.requirePostLink || features.requirePostLinkIsMedia) notes.push('It only takes posts with a link, so it refuses book lists.');
  if (features.requirePostFlairs || features.requireAuthorFlairs) notes.push('It wants a label on every post or author, which the indexer tool can’t add.');
  if (features.pseudonymityMode === 'per-author') notes.push('It shows another key in place of the publisher’s own.');
  else if (features.pseudonymityMode)
    notes.push('It gives people a new key for each post, so nobody can tell that two lists come from the same person. Updates arrive as separate lists.');
  if (challenges.some((c) => c.pendingApproval)) notes.push('A moderator may have to approve a post before others see it.');
  const said = rules.filter((rule) => typeof rule === 'string' && rule.trim());
  return { ...kindOf(settings, posts, lists), notes, rules: said.slice(0, MAX_RULES).map((rule) => rule.trim().slice(0, 300)) };
}
export const verdicts: Record<Fit['kind'], string> = { made: 'Made for book lists', other: 'Not made for book lists', unknown: 'Not clear if it’s for book lists' };
