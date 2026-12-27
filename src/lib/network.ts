// How readers with a browser and readers with the Mac app find each other.
//
// Browsers only exchange books over WebRTC. A tracker introduces them: it sees
// the address of everyone who gets or shares a book, and the book's torrent ID,
// but never the book itself. These two are open to anyone and belong to other people.
export const readerTrackers = ['wss://tracker.openwebtorrent.com', 'wss://tracker.webtorrent.dev'];
// Tells a browser its own public address, which most home networks hide from it.
// The Mac app's BitTorrent library uses the same server.
export const addressServer = 'stun:stun.l.google.com:19302';

// Where Bitsocial apps look up who has a community. Each one learns which
// community was asked for, and any one of them is enough. The first three belong
// to the Bitsocial project. The last two are run by others.
const routers = ['https://routing.lol', 'https://peers.pleb.bot', 'https://routerofbitsocial.xyz', 'https://peers.forumindex.com', 'https://peers.plebpubsub.xyz'];
// Names that end in .bso are kept on Ethereum. These are only asked for one of those.
export const ethereum = ['https://ethereum-rpc.publicnode.com', 'https://eth.drpc.org', 'https://eth.merkle.io'];

// What the reader can change. `node` is the address of a Bitsocial node of
// their own. The app then asks that one alone, and no router.
export type Connections = { routers: string[]; trackers: string[]; node: string };
export const defaults: Connections = { routers, trackers: readerTrackers, node: '' };
const isAddress = (v: unknown, protocols: string[]): v is string =>
  typeof v === 'string' && v.length <= 300 && URL.canParse(v) && protocols.includes(new URL(v).protocol);
const isOwn = (v: string) => ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(v).hostname);
export const isRouter = (v: unknown): v is string => isAddress(v, ['https:']);
export const isTracker = (v: unknown): v is string => isAddress(v, ['wss:']) || (isAddress(v, ['ws:']) && isOwn(v));
// A node elsewhere needs an encrypted connection. The address holds the key to it.
export const isNode = (v: unknown): v is string => v === '' || isAddress(v, ['wss:']) || (isAddress(v, ['ws:']) && isOwn(v));
export function readConnections(v: unknown, standard = defaults): Connections {
  const { routers: r, trackers: t, node } = (v !== null && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const some = (list: unknown, test: (x: unknown) => x is string, otherwise: string[]) =>
    Array.isArray(list) ? [...new Set(list.filter(test))].slice(0, 12) : otherwise;
  return { routers: some(r, isRouter, standard.routers), trackers: some(t, isTracker, standard.trackers), node: isNode(node) ? node : '' };
}
