// The web app keeps its page in the address, so Back, reloads and links work.
import type { Route } from './library.ts';

const pages: [Route, string][] = [
  ['browse', '#browse'],
  ['saved', '#saved'],
  ['indexes', '#indexers'],
];
export const routeAt = (hash: string): Route => pages.find(([, name]) => name === hash)?.[0] ?? 'home';
export const addressOf = (route: Route): string => pages.find(([name]) => name === route)?.[1] ?? location.pathname + location.search;
