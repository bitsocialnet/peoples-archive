// What a reader can add: a link, an address or a file, and the books in it.
// Nobody should have to know which kind of thing they have, so the app finds out.
import { MAX_MANIFEST, endings, formatNames, isOpenUrl, readManifest, validBook } from '../catalogue/format.ts';
import type { Book, Format } from '../catalogue/format.ts';
import { MAX_COLLECTION, readCollection } from '../catalogue/collection.ts';
import type { CollectionManifest } from '../catalogue/collection.ts';
import { importDoab } from '../catalogue/importers/doab.ts';
import { importGutenbergCsv } from '../catalogue/importers/gutenberg.ts';
import { importArxivAtom, importOpenAlex } from '../catalogue/importers/openalex.ts';
import { importOpds } from '../catalogue/importers/opds.ts';
import { title as cleanTitle } from '../catalogue/text.ts';
import { openTorrent, pathIn } from '../src/lib/torrent.ts';
import type { Torrent } from '../src/lib/torrent.ts';
import { sha256 } from './post.ts';

// `torrent` names the file that the Mac app made for a folder of the reader's own books.
export type Found = { books: Book[]; skipped: number; name: string; torrent?: string };
type InspectedCollection =
  | { kind: 'collection'; baseUrl: string; collection: CollectionManifest }
  | { kind: 'manifest'; baseUrl: string; name: string; about: string; count: number; sha256: string };
export type Opened =
  | InspectedCollection
  | ({ kind: 'books' } & Found)
  // One book. Its title is for the reader to say.
  | { kind: 'file'; url: string; format: Format; name: string }
  | { kind: 'error'; reason: 'address' | 'magnet' | 'blocked' | 'missing' | 'empty' | 'size' };

const MAX_BYTES = 64 * 1024 * 1024;
const MAX_NAME = 60;
// As a person would write it. A name can have a % that means nothing else.
const decoded = (path: string) => {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
};
const formatOf = (path: string): Format | undefined => formatNames.find((f) => path.toLowerCase().endsWith(f === 'daisy' ? '_daisy.zip' : endings[f]));
const nameOf = (path: string) =>
  path
    .replace(/\/+$/, '')
    .split('/')
    .at(-1)!
    .replace(/\.[^.]+$/, '')
    .replaceAll('_', ' ')
    .trim()
    .slice(0, MAX_NAME);

function booksInTorrent(torrent: Torrent): Book[] {
  const editions = new Map<string, { format: Format; path: string; bytes: number }[]>();
  for (const file of torrent.files) {
    const path = pathIn(torrent, file);
    const format = formatOf(path);
    if (!format) continue;
    const stem = path.slice(0, -endings[format].length);
    const listed = editions.get(stem) ?? [];
    if (!listed.some((f) => f.format === format)) editions.set(stem, [...listed, { format, path, bytes: file.bytes }]);
  }
  const books: Book[] = [];
  for (const [stem, files] of [...editions].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const leaf = (stem.split('/').at(-1) ?? stem).replaceAll('_', ' ');
    const [, before, year = ''] = /^(.*?)\s*[([](1[4-9]\d\d|20\d\d)[)\]]\s*$/.exec(leaf) ?? [undefined, leaf];
    const [by, ...rest] = before.split(/\s+[-–—]\s+/);
    const book: Book = {
      id: editions.size > 1 ? `${torrent.btih}.${books.length + 1}` : torrent.btih,
      title: cleanTitle(rest.join(' - ') || by),
      author: rest.length ? by.trim().slice(0, 200) : '',
      volume: '',
      year: Number(year) || 0,
      language: '',
      btih: torrent.btih,
      formats: files.map((f) => f.format),
      files,
    };
    if (validBook(book)) books.push(book);
  }
  return books;
}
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
      return torrent.closed ? nothing : { books: booksInTorrent(torrent), skipped: 0, name: torrent.name.replaceAll('_', ' ').slice(0, MAX_NAME) };
    }
    return { ...booksInText(new TextDecoder().decode(data), baseUrl), name: nameOf(path) };
  } catch {
    return nothing;
  }
}

// A site doesn’t always say how much it sends, so this counts. Beyond the limit there is no answer.
export async function readUpTo(reply: Response, limit: number): Promise<Uint8Array<ArrayBuffer> | undefined> {
  const reader = reply.body?.getReader();
  const pieces: Uint8Array<ArrayBuffer>[] = [];
  let bytes = 0;
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.length;
    if (bytes > limit) {
      await reader.cancel();
      return undefined;
    }
    pieces.push(value);
  }
  return new Uint8Array(await new Blob(pieces).arrayBuffer());
}

export async function openLink(typed: string, fetcher: typeof fetch): Promise<Opened> {
  const text = typed.trim();
  if (/^magnet:/i.test(text)) return { kind: 'error', reason: 'magnet' };
  // “example.org:8443” names a port and no scheme.
  const address = /^[a-z][a-z0-9+.-]*:(?!\d+(?:[/?#]|$))/i.test(text) ? text : 'https://' + text;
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
  const found = await booksInFile(pathname === '/' ? new URL(address).hostname + '.' : path, data, reply.url || address);
  return found.books.length ? { kind: 'books', ...found, name: found.name || new URL(address).hostname } : { kind: 'error', reason: 'empty' };
}
