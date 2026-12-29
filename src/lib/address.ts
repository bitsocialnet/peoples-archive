// The web app keeps its page in the address, so Back, reloads and links work.
import { kinds } from '../../catalogue/format.ts';
import type { Kind } from '../../catalogue/format.ts';
import { kindNames } from './kinds.ts';
import type { Route } from './library.ts';

// Each kind of file has a page of its own. `browse` shows all of them.
type Place = { route: Route; kind: Kind | '' };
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
export function placeAt(hash: string): Place {
  const kind = kinds.find((k) => '#' + kindNames[k].page === hash);
  if (kind) return { route: 'browse', kind };
  return { route: pages.find(([, name]) => name === hash || hash.startsWith(name + '/'))?.[0] ?? 'home', kind: '' };
}
// A community in a link to what it shares: #collections/<address>
export const communityAt = (hash: string): string => /^#(?:collections|indexers)\/([A-Za-z0-9.-]{1,120})$/.exec(hash)?.[1] ?? '';
// Somebody’s profile: #people/<address>
export const personAt = (hash: string): string => /^#people\/([A-Za-z0-9.-]{1,120})$/.exec(hash)?.[1] ?? '';
export const linkToPerson = (key: string): string => location.href.split('#')[0] + '#people/' + key;
export const linkTo = (community: string): string => location.href.split('#')[0] + '#collections/' + community;
export const addressOf = ({ route, kind }: Place): string =>
  route === 'browse' && kind ? '#' + kindNames[kind].page : (pages.find(([name]) => name === route)?.[1] ?? location.pathname + location.search);
