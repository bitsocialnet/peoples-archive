// The web app keeps its page in the address, so Back, reloads and links work.
import type { Route } from './library.ts';

const pages: [Route, string][] = [
  ['browse', '#browse'],
  ['saved', '#saved'],
  ['collections', '#collections'],
  ['community', '#community'],
  ['topics', '#topics'],
  ['keep', '#keep'],
  // Links from before these pages had plainer names, and to one person.
  ['collections', '#indexers'],
  ['topics', '#directories'],
  ['community', '#people'],
];
export const routeAt = (hash: string): Route => pages.find(([, name]) => name === hash || hash.startsWith(name + '/'))?.[0] ?? 'home';
// A community in a link to what it shares: #collections/<address>
export const communityAt = (hash: string): string => /^#(?:collections|indexers)\/([A-Za-z0-9.-]{1,120})$/.exec(hash)?.[1] ?? '';
// Somebody’s profile: #people/<address>
export const personAt = (hash: string): string => /^#people\/([A-Za-z0-9.-]{1,120})$/.exec(hash)?.[1] ?? '';
export const linkToPerson = (key: string): string => location.href.split('#')[0] + '#people/' + key;
export const linkTo = (community: string): string => location.href.split('#')[0] + '#collections/' + community;
export const addressOf = (route: Route): string => pages.find(([name]) => name === route)?.[1] ?? location.pathname + location.search;
