// The web app keeps its page in the address, so Back, reloads and links work.
import type { Route } from './library.ts';

const pages: [Route, string][] = [
  ['browse', '#browse'],
  ['saved', '#saved'],
  ['indexes', '#indexers'],
  ['keep', '#keep'],
];
export const routeAt = (hash: string): Route => pages.find(([, name]) => name === hash || hash.startsWith(name + '/'))?.[0] ?? 'home';
// A community in a link to its indexers: #indexers/<address>
export const communityAt = (hash: string): string => /^#indexers\/([A-Za-z0-9.-]{1,120})$/.exec(hash)?.[1] ?? '';
export const linkTo = (community: string): string => location.href.split('#')[0] + '#indexers/' + community;
export const addressOf = (route: Route): string => pages.find(([name]) => name === route)?.[1] ?? location.pathname + location.search;
