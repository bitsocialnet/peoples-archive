// The web app keeps its page in the address, so Back, reloads and links work.
import { kinds } from '../../catalogue/format.ts';
import type { Kind } from '../../catalogue/format.ts';
import { kindNames } from './kinds.ts';
import type { Route } from './library.ts';

export type ForumTab = 'sections' | 'latest' | 'communities' | 'pass';
export type ForumView = { tab: 'sections'; section?: string } | { tab: 'latest' } | { tab: 'communities'; community?: string; thread?: string } | { tab: 'pass' };

export const defaultForum: ForumView = { tab: 'sections' };

// Each kind of file has a page of its own. `browse` shows all of them. `person` is whose profile it is, if not the reader's.
// `discover` is the page with what others share, next to the reader's own sources.
export type Place = { route: Route; kind: Kind | ''; forum?: ForumView; person?: string; discover?: boolean };

const pages: [Route, string][] = [
  ['browse', '#browse'],
  ['saved', '#saved'],
  ['sources', '#sources'],
  ['forum', '#forum'],
  ['profile', '#profile'],
  ['about', '#about'],
  ['faq', '#faq'],
  ['keep', '#keep'],
  // Links from before these pages had plainer or newer names.
  ['sources', '#collections'],
  ['sources', '#indexers'],
  ['forum', '#community'],
  ['forum', '#topics'],
  ['forum', '#directories'],
  ['profile', '#people'],
];

const decodeSegment = (segment: string): string => {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
};

function forumAt(hash: string): ForumView {
  if (hash === '#forum/latest') return { tab: 'latest' };
  if (hash === '#forum/communities') return { tab: 'communities' };
  if (hash === '#forum/pass') return { tab: 'pass' };
  const section = /^#forum\/s\/([a-z0-9-]{1,64})$/.exec(hash)?.[1];
  if (section) return { tab: 'sections', section };
  const threadMatch = /^#forum\/c\/([^/]{1,160})\/t\/([^/]{1,160})$/.exec(hash);
  if (threadMatch) return { tab: 'communities', community: decodeSegment(threadMatch[1]), thread: decodeSegment(threadMatch[2]) };
  const community = /^#forum\/c\/([^/]{1,160})$/.exec(hash)?.[1];
  if (community) return { tab: 'communities', community: decodeSegment(community) };
  return defaultForum;
}

// Somebody’s profile: #profile/<address>. Links from before it had a page of its own still work.
const personAt = (hash: string): string => /^#(?:profile|forum\/u|people)\/([A-Za-z0-9.-]{1,120})$/.exec(hash)?.[1] ?? '';

const DISCOVER = '#sources/discover';
export function placeAt(hash: string): Place {
  const person = personAt(hash);
  if (person || hash === '#forum/profile') return { route: 'profile', kind: '', ...(person && { person }) };
  const kind = kinds.find((k) => '#' + kindNames[k].page === hash);
  if (kind) return { route: 'browse', kind };
  const route = pages.find(([, name]) => name === hash || hash.startsWith(name + '/'))?.[0] ?? 'home';
  if (route === 'forum') return { route: 'forum', kind: '', forum: forumAt(hash) };
  return { route, kind: '', ...(hash === DISCOVER && { discover: true }) };
}

// A community in a link to what it shares: #sources/<address> (and legacy #collections / #indexers)
export const communityAt = (hash: string): string => (hash === DISCOVER ? '' : (/^#(?:sources|collections|indexers)\/([A-Za-z0-9.-]{1,120})$/.exec(hash)?.[1] ?? ''));
export const linkToPerson = (key: string): string => location.href.split('#')[0] + '#profile/' + encodeURIComponent(key);
export const linkTo = (community: string): string => location.href.split('#')[0] + '#sources/' + encodeURIComponent(community);
export const linkToCommunity = (community: string): string => location.href.split('#')[0] + '#forum/c/' + encodeURIComponent(community);
export const linkToThread = (community: string, cid: string): string =>
  location.href.split('#')[0] + '#forum/c/' + encodeURIComponent(community) + '/t/' + encodeURIComponent(cid);

export function addressOf({ route, kind, forum, person, discover }: Place): string {
  if (route === 'sources' && discover) return DISCOVER;
  if (route === 'browse' && kind) return '#' + kindNames[kind].page;
  if (route === 'forum' && forum) {
    if (forum.tab === 'sections') return forum.section ? '#forum/s/' + encodeURIComponent(forum.section) : '#forum';
    if (forum.tab === 'latest') return '#forum/latest';
    if (forum.tab === 'pass') return '#forum/pass';
    if (forum.community && forum.thread) return '#forum/c/' + encodeURIComponent(forum.community) + '/t/' + encodeURIComponent(forum.thread);
    if (forum.community) return '#forum/c/' + encodeURIComponent(forum.community);
    return '#forum/communities';
  }
  if (route === 'profile' && person) return '#profile/' + encodeURIComponent(person);
  return pages.find(([name]) => name === route)?.[1] ?? location.pathname + location.search;
}
