// An RSS feed of torrents, as many sites publish one. Each item only leads to a torrent, and the torrent says which
// files are in it, so every new one has to be opened once. The reader's source grows as the feed does.
import { isOpenUrl } from '../catalogue/format.ts';
import type { Book } from '../catalogue/format.ts';
import { element, elements, parseAttrs, plain, unescapeXml } from '../catalogue/importers/xml.ts';
import { MAX_TORRENT, btihIn, openTorrent } from '../src/lib/torrent.ts';
import type { Bytes, Torrent } from '../src/lib/torrent.ts';
import { booksIn } from './files.ts';
import { readUpTo } from './post.ts';

// Asks the people who share a torrent which files are in it.
export type AskAround = (btih: string) => Promise<Bytes>;
export type Tools = { fetch: typeof fetch; ask?: AskAround };
// `seen` are the items that the app has opened already, and `at` is when it last read the feed.
export type Feed = { url: string; seen: string[]; at: number };
// `waiting` counts the items that nobody could give yet. The next look tries them again. `silent` are those it asked for.
type ReadFeed = { name: string; books: Book[]; skipped: number; seen: string[]; silent: string[]; waiting: number };

// Feeds list the newest first. Some hold everything the site ever had.
const MAX_ITEMS = 200;
const AT_ONCE = 5;
type Item = { id: string; btih?: string; url?: string };

export function isFeed(text: string): boolean {
  const start = text.slice(0, 2000);
  return /<(?:rss|rdf:RDF)[\s>]/i.test(start) || (/<feed[\s>]/i.test(start) && /application\/x-bittorrent|magnet:\?xt=/i.test(text));
}
export const isFeedState = (v: unknown): v is Feed => {
  const { url, seen, at } = (v ?? {}) as Partial<Record<keyof Feed, unknown>>;
  return isOpenUrl(url) && typeof at === 'number' && Array.isArray(seen) && seen.length <= MAX_ITEMS && seen.every((id) => typeof id === 'string' && id.length <= 700);
};

// A feed is not from the reader, so it can only send the app to sites on the internet.
function torrentAt(link: string, base: string): string | undefined {
  if (!link || !URL.canParse(link, base)) return undefined;
  const { href, hostname } = new URL(link, base);
  return isOpenUrl(href) && hostname.includes('.') && !/^[\d.]+$|\.(?:local|internal|localhost)$/.test(hostname) ? href : undefined;
}
function itemOf(xml: string, base: string): Item | undefined {
  const text = plain(xml);
  const [magnet = ''] = /magnet:\?[^\s"'<>]+/i.exec(text) ?? [];
  const [, named, valued] = /<(?:[\w-]+:)?infohash[^<>]*>\s*(\w{32,40})\s*<|\bname=["']infohash["']\s+value=["'](\w{32,40})["']/i.exec(xml) ?? [];
  const btih = btihIn(magnet) ?? btihIn('magnet:?xt=urn:btih:' + (named ?? valued ?? ''));
  const tags = [...xml.matchAll(/<(?:[\w-]+:)?(?:enclosure|link|content)\b[^<>]*>/gi)].map(([tag]) => parseAttrs(tag));
  const attached = tags.find(({ type }) => type === 'application/x-bittorrent');
  const links = [
    attached?.url ?? attached?.href,
    ...tags.flatMap((t) => [t.url, t.href]),
    ...[...xml.matchAll(/>\s*(?:<!\[CDATA\[)?\s*(https?:[^\s<>\]]+)/gi)].map(([, link]) => unescapeXml(link)),
  ];
  const url = links.flatMap((link, i) => (link && (i === 0 || /\.torrent(?:[?#]|$)/i.test(link)) ? (torrentAt(link, base) ?? []) : []))[0];
  return btih || url ? { id: btih ?? url!, ...(btih && { btih }), ...(url && { url }) } : undefined;
}
export function itemsInFeed(text: string, base: string): { name: string; items: Item[] } {
  const items = new Map<string, Item>();
  for (const tag of ['item', 'entry']) {
    for (const xml of elements(text, tag)) {
      if (items.size >= MAX_ITEMS) break;
      const item = itemOf(xml, base);
      if (item) items.set(item.id, item);
    }
  }
  const head = text.slice(0, Math.max(0, text.search(/<(?:item|entry)[\s>]/i)));
  return { name: plain(element(head, 'title')).trim(), items: [...items.values()] };
}

// What an item leads to. `null` is a torrent that the app can't use, and `undefined` is no answer.
async function open({ btih, url }: Item, { fetch: fetcher, ask }: Tools): Promise<Torrent | null | undefined> {
  const isTorrent = (data: Bytes) => /^d\d+:/.test(new TextDecoder('latin1').decode(data.subarray(0, 8)));
  const read = (data?: Bytes) => (data && isTorrent(data) ? openTorrent(data).catch(() => null) : undefined);
  if (url) {
    const reply = await fetcher(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(20_000) }).catch(() => undefined);
    const torrent = await read(reply?.ok ? await readUpTo(reply, MAX_TORRENT).catch(() => undefined) : undefined);
    if (torrent === null || (torrent && (!btih || torrent.btih === btih))) return torrent;
  }
  const torrent = btih && ask ? await read(await ask(btih).catch(() => undefined)) : undefined;
  return torrent && torrent.btih !== btih ? undefined : torrent;
}
// The files of every item that is not in `seen`. After `patience` it goes on with what it has.
export async function readItems(text: string, base: string, tools: Tools, seen: ReadonlySet<string>, patience: number): Promise<ReadFeed> {
  const { name, items } = itemsInFeed(text, base);
  const done = new Set(items.filter(({ id }) => seen.has(id)).map(({ id }) => id));
  const next = items.filter(({ id }) => !done.has(id));
  const books: Book[] = [];
  const silent: string[] = [];
  let skipped = 0;
  let late = false;
  const work = async () => {
    for (let item = next.shift(); item && !late; item = next.shift()) {
      const torrent = await open(item, tools);
      if (late) return;
      if (torrent === undefined) {
        silent.push(item.id);
        continue;
      }
      done.add(item.id);
      // A private torrent is only for members of its site.
      const found = torrent && !torrent.closed ? booksIn(torrent) : undefined;
      books.push(...(found?.books ?? []));
      skipped += found?.skipped.length ?? 1;
    }
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([Promise.all(Array.from({ length: AT_ONCE }, work)), new Promise((stop) => (timer = setTimeout(stop, patience)))]);
  clearTimeout(timer);
  late = true;
  return { name, books, skipped, seen: [...done], silent: [...silent], waiting: items.length - done.size };
}
