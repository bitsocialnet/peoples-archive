// The web app keeps its page in the address, so Back, reloads and links work.
import { kinds } from '../../catalogue/format.ts';
import type { Kind } from '../../catalogue/format.ts';
import { kindNames } from './kinds.ts';
import type { Route } from './library.ts';

export type ForumTab = 'sections' | 'latest' | 'communities' | 'profile';
export type ForumView =
  | { tab: 'sections'; section?: string }
  | { tab: 'latest' }
  | { tab: 'communities'; community?: string; thread?: string }
  | { tab: 'profile'; person?: string };

export const defaultForum: ForumView = { tab: 'sections' };

// Each kind of file has a page of its own. `browse` shows all of them.
export type Place = { route: Route; kind: Kind | ''; forum?: ForumView };

const pages: [Route, string][] = [
  ['browse', '#browse'],
  ['saved', '#saved'],
  ['sources', '#sources'],
  ['forum', '#forum'],
  ['about', '#about'],
  ['faq', '#faq'],
  ['keep', '#keep'],
  // Links from before these pages had plainer or newer names.
  ['sources', '#collections'],
  ['sources', '#indexers'],
  ['forum', '#community'],
  ['forum', '#topics'],
  ['forum', '#directories'],
  ['forum', '#people'],
];

const decodeSegment = (segment: string): string => {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
};

function forumAt(hash: string): ForumView {
  if (hash === '#people') return { tab: 'profile' };
  const legacyPerson = /^#people\/([A-Za-z0-9.-]{1,120})$/.exec(hash)?.[1];
  if (legacyPerson) return { tab: 'profile', person: legacyPerson };
  if (hash === '#forum/latest') return { tab: 'latest' };
  if (hash === '#forum/communities') return { tab: 'communities' };
  if (hash === '#forum/profile') return { tab: 'profile' };
  const section = /^#forum\/s\/([a-z0-9-]{1,64})$/.exec(hash)?.[1];
  if (section) return { tab: 'sections', section };
  const threadMatch = /^#forum\/c\/([^/]{1,160})\/t\/([^/]{1,160})$/.exec(hash);
  if (threadMatch) return { tab: 'communities', community: decodeSegment(threadMatch[1]), thread: decodeSegment(threadMatch[2]) };
  const community = /^#forum\/c\/([^/]{1,160})$/.exec(hash)?.[1];
  if (community) return { tab: 'communities', community: decodeSegment(community) };
  const person = /^#forum\/u\/([A-Za-z0-9.-]{1,120})$/.exec(hash)?.[1];
  if (person) return { tab: 'profile', person };
  return defaultForum;
}

export function placeAt(hash: string): Place {
  const kind = kinds.find((k) => '#' + kindNames[k].page === hash);
  if (kind) return { route: 'browse', kind };
  const route = pages.find(([, name]) => name === hash || hash.startsWith(name + '/'))?.[0] ?? 'home';
  if (route === 'forum') return { route: 'forum', kind: '', forum: forumAt(hash) };
  return { route, kind: '' };
}

// A community in a link to what it shares: #sources/<address> (and legacy #collections / #indexers)
export const communityAt = (hash: string): string => /^#(?:sources|collections|indexers)\/([A-Za-z0-9.-]{1,120})$/.exec(hash)?.[1] ?? '';
// Somebody’s profile: #forum/u/<address> or #people/<address>
export const personAt = (hash: string): string => /^#(?:forum\/u|people)\/([A-Za-z0-9.-]{1,120})$/.exec(hash)?.[1] ?? '';
export const linkToPerson = (key: string): string => location.href.split('#')[0] + '#forum/u/' + encodeURIComponent(key);
export const linkTo = (community: string): string => location.href.split('#')[0] + '#sources/' + encodeURIComponent(community);
export const linkToCommunity = (community: string): string => location.href.split('#')[0] + '#forum/c/' + encodeURIComponent(community);
export const linkToThread = (community: string, cid: string): string =>
  location.href.split('#')[0] + '#forum/c/' + encodeURIComponent(community) + '/t/' + encodeURIComponent(cid);

export function addressOf({ route, kind, forum }: Place): string {
  if (route === 'browse' && kind) return '#' + kindNames[kind].page;
  if (route === 'forum' && forum) {
    if (forum.tab === 'sections') return forum.section ? '#forum/s/' + encodeURIComponent(forum.section) : '#forum';
    if (forum.tab === 'latest') return '#forum/latest';
    if (forum.tab === 'profile') return forum.person ? '#forum/u/' + encodeURIComponent(forum.person) : '#forum/profile';
    if (forum.community && forum.thread) return '#forum/c/' + encodeURIComponent(forum.community) + '/t/' + encodeURIComponent(forum.thread);
    if (forum.community) return '#forum/c/' + encodeURIComponent(forum.community);
    return '#forum/communities';
  }
  return pages.find(([name]) => name === route)?.[1] ?? location.pathname + location.search;
}
