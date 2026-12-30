// What a reader can add: a link, an address or a file, and the books in it.
// Nobody should have to know which kind of thing they have, so the app finds out.
import { MAX_MANIFEST, formatOf, isOpenUrl, readManifest } from '../catalogue/format.ts';
import type { Book, Format } from '../catalogue/format.ts';
import { MAX_COLLECTION, readCollection } from '../catalogue/collection.ts';
import type { CollectionManifest } from '../catalogue/collection.ts';
import { importDoab } from '../catalogue/importers/doab.ts';
import { importGutenbergCsv } from '../catalogue/importers/gutenberg.ts';
import { importArxivAtom, importOpenAlex } from '../catalogue/importers/openalex.ts';
import { importOpds } from '../catalogue/importers/opds.ts';
import { title as cleanTitle } from '../catalogue/text.ts';
import { btihIn, openTorrent } from '../src/lib/torrent.ts';
import { isFeed, readItems } from './feed.ts';
import type { AskAround, Feed } from './feed.ts';
import { booksIn } from './files.ts';
import { readUpTo, sha256 } from './post.ts';

// `torrent` names the file that the Mac app made for a folder of the reader's own books. A source from an RSS feed
// keeps up with it, and `waiting` is how many of its torrents nobody could open yet.
export type Found = { books: Book[]; skipped: number; name: string; torrent?: string; feed?: Feed; waiting?: number };
type InspectedCollection =
  | { kind: 'collection'; baseUrl: string; collection: CollectionManifest }
  | { kind: 'manifest'; baseUrl: string; name: string; about: string; count: number; sha256: string };
export type Opened =
  | InspectedCollection
  | ({ kind: 'books' } & Found)
  // One book. Its title is for the reader to say.
  | { kind: 'file'; url: string; format: Format; name: string }
  | { kind: 'error'; reason: 'address' | 'magnet' | 'nobody' | 'feed' | 'blocked' | 'missing' | 'empty' | 'size' };

const MAX_BYTES = 64 * 1024 * 1024;
const MAX_NAME = 60;
// How long somebody looks at a progress bar before the app shows what it has from a feed. The rest follows later.
const PATIENCE = 45_000;
// As a person would write it. A name can have a % that means nothing else.
const decoded = (path: string) => {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
};
const nameOf = (path: string) =>
  path
    .replace(/\/+$/, '')
    .split('/')
    .at(-1)!
    .replace(/\.[^.]+$/, '')
    .replaceAll('_', ' ')
    .trim()
    .slice(0, MAX_NAME);

// The kinds of list that libraries publish: OPDS, OpenAlex, arXiv, DOAB, and Gutenberg's own.
// The links in one can start from its own address.
function booksInText(text: string, baseUrl?: string): { books: Book[]; skipped: number } {
  const trimmed = text.replace(/^\uFEFF/, '').trimStart();
  const from = baseUrl ? { baseUrl } : {};
  if (trimmed.startsWith('<')) return /arxiv\.org\/abs\//i.test(trimmed) ? importArxivAtom(trimmed) : importOpds(trimmed, from);
  if (/^[{[]/.test(trimmed)) {
    if (trimmed.includes('"publications"')) return importOpds(trimmed, from);
    return trimmed.includes('"open_access"') ? importOpenAlex(trimmed) : importDoab(trimmed);
  }
  return trimmed.slice(0, 300).toLowerCase().includes('text#') ? importGutenbergCsv(trimmed) : importDoab(trimmed);
}
export async function booksInFile(path: string, data: Uint8Array<ArrayBuffer>, baseUrl?: string): Promise<Found> {
  const nothing = { books: [], skipped: 0, name: nameOf(path) };
  try {
    // Every torrent starts with a dictionary. No list of books starts like this.
    if (/^d\d+:/.test(new TextDecoder('latin1').decode(data.subarray(0, 8)))) {
      const torrent = await openTorrent(data);
      if (torrent.closed) return nothing;
      const { books, skipped } = booksIn(torrent);
      return { books, skipped: skipped.length, name: torrent.name.replaceAll('_', ' ').slice(0, MAX_NAME).trim() };
    }
    return { ...booksInText(new TextDecoder().decode(data), baseUrl), name: nameOf(path) };
  } catch {
    return nothing;
  }
}

async function openMagnet(link: string, ask?: AskAround): Promise<Opened> {
  const btih = btihIn(link);
  if (!btih) return { kind: 'error', reason: 'magnet' };
  const data = await ask?.(btih).catch(() => undefined);
  const torrent = data && (await openTorrent(data).catch(() => undefined));
  if (!data || torrent?.btih !== btih) return { kind: 'error', reason: 'nobody' };
  const found = await booksInFile('', data);
  return found.books.length ? { kind: 'books', ...found } : { kind: 'error', reason: 'empty' };
}
export async function openLink(typed: string, fetcher: typeof fetch, ask?: AskAround): Promise<Opened> {
  const link = typed.trim();
  if (/^magnet:/i.test(link)) return openMagnet(link, ask);
  // “example.org:8443” names a port and no scheme.
  const address = /^[a-z][a-z0-9+.-]*:(?!\d+(?:[/?#]|$))/i.test(link) ? link : 'https://' + link;
  if (!isOpenUrl(address) || !new URL(address).hostname.includes('.')) return { kind: 'error', reason: 'address' };
  const { pathname } = new URL(address);
  const path = decoded(pathname);
  const get = (url: string) => fetcher(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(30_000) }).catch(() => undefined);

  const [, folder, named] = /^(.*?)(?:(collection|manifest)\.json)?$/.exec(address.split(/[?#]/)[0]) ?? [];
  const isFolder = !!named || !/\.[a-z0-9]{2,6}$/i.test(pathname);
  if (isFolder) {
    const baseUrl = folder.endsWith('/') ? folder : folder + '/';
    const read = async (name: string, limit: number) => {
      const reply = await get(baseUrl + name);
      const data = reply?.ok ? await readUpTo(reply, limit).catch(() => undefined) : undefined;
      return data && new TextDecoder().decode(data);
    };
    const collection = named === 'manifest' ? undefined : await read('collection.json', MAX_COLLECTION);
    try {
      if (collection) return { kind: 'collection', baseUrl, collection: readCollection(collection) };
    } catch {}
    const manifest = await read('manifest.json', MAX_MANIFEST);
    try {
      if (manifest) {
        const { name, about, count } = readManifest(manifest);
        return { kind: 'manifest', baseUrl, name, about, count, sha256: await sha256(new TextEncoder().encode(manifest)) };
      }
    } catch {}
  }
  const format = formatOf(pathname);
  if (format) return { kind: 'file', url: address, format, name: cleanTitle(nameOf(path).replace(/[-_]+/g, ' ')) };
  const reply = await get(address);
  // A web page can’t tell a site that refuses it from one that is down.
  if (!reply) return { kind: 'error', reason: 'blocked' };
  if (!reply.ok) return { kind: 'error', reason: 'missing' };
  const data = await readUpTo(reply, MAX_BYTES).catch(() => 'cut' as const);
  if (!data) return { kind: 'error', reason: 'size' };
  if (data === 'cut') return { kind: 'error', reason: 'blocked' };
  const text = new TextDecoder().decode(data);
  if (isFeed(text)) {
    const { name, books, skipped, seen, waiting } = await readItems(text, reply.url || address, { fetch: fetcher, ask }, new Set(), PATIENCE);
    if (!books.length) return { kind: 'error', reason: waiting ? 'feed' : 'empty' };
    const feed = { url: address, seen, at: Date.now() };
    return { kind: 'books', books, skipped, name: name.slice(0, MAX_NAME).trim() || new URL(address).hostname, feed, waiting };
  }
  const found = await booksInFile(pathname === '/' ? new URL(address).hostname + '.' : path, data, reply.url || address);
  return found.books.length ? { kind: 'books', ...found, name: found.name || new URL(address).hostname } : { kind: 'error', reason: 'empty' };
}
