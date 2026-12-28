// Project Gutenberg's books, as the Internet Archive keeps them. Unlike
// gutenberg.org, it lets a web page read them, and each has a torrent.
// Metadata only. No book is downloaded.
//
//   node catalogue/gutenberg.ts [outdir] [created]
//
// Gutenberg also offers books whose authors gave permission, and those stay in
// copyright. Only a book that carries Gutenberg's own public-domain note is
// listed, so one without any note is left out too.
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { page } from './archive-org.ts';
import type { Item } from './archive-org.ts';
import { writeCatalogue } from './build.ts';
import { validBook } from './format.ts';
import type { Book, Format } from './format.ts';
import { author, language, title } from './text.ts';

const NOTE = 'Public domain in the USA.';
export const query = `collection:gutenberg AND mediatype:texts AND format:"Archive BitTorrent" AND rights:"${NOTE}"`;

type Marked = Item & { rights?: Item['title']; subject?: Item['title'] };
const first = (v: Item['title']): string | number => (typeof v === 'object' ? v[0] : v) ?? '';
// The search ignores punctuation and may match one note among several, so read the note itself.
export const isPublicDomain = ({ rights }: Marked): boolean => [rights ?? ''].flat().length === 1 && first(rights) === NOTE;

// The most downloaded books include explicit ones, some about children. The app suggests this list to
// everybody, so it leaves out what the library itself calls erotica.
export const isExplicit = ({ subject }: Marked): boolean => [subject ?? ''].flat().some((s) => /\berotic|\bpornograph/i.test(String(s)));

export function gutenbergBook(item: Marked, formats: Format[]): Book | undefined {
  // The year is when Gutenberg published its copy, if there is one. The book's own is not recorded.
  const row: Book = {
    id: item.identifier,
    title: title(item.title),
    author: author(item.creator),
    volume: '',
    year: 0,
    language: language(item.language),
    btih: String(first(item.btih)).toLowerCase(),
    formats,
  };
  return isPublicDomain(item) && !isExplicit(item) && validBook(row) ? row : undefined;
}

async function all(q: string, fields: string): Promise<Marked[]> {
  const items: Marked[] = [];
  let cursor: string | undefined;
  let total: number | undefined;
  do {
    const data = await page({ q, fields, count: '10000', ...(cursor && { cursor }) });
    total ??= data.total;
    items.push(...data.items);
    cursor = data.cursor;
  } while (cursor);
  if (items.length < total * 0.99) throw Error(`Only ${items.length} of ${total}`);
  return items;
}

if (import.meta.main) {
  const out = resolve(process.argv[2] ?? 'local/catalogue/gutenberg');
  const created = process.argv[3] ?? new Date().toISOString().slice(0, 10);
  const [items, texts, epubs] = await Promise.all([
    all(query, 'identifier,title,creator,language,btih,downloads,rights,subject'),
    all(`${query} AND format.raw:"Text"`, 'identifier'),
    all(`${query} AND format.raw:"EPUB"`, 'identifier'),
  ]);
  const [text, epub] = [texts, epubs].map((list) => new Set(list.map(({ identifier }) => identifier)));
  const seen = new Set<string>();
  const books = items
    .toSorted((a, b) => Number(first(b.downloads)) - Number(first(a.downloads)) || (a.identifier < b.identifier ? -1 : 1))
    .flatMap((item) => {
      const formats: Format[] = [...(epub.has(item.identifier) ? (['epub'] as const) : []), ...(text.has(item.identifier) ? (['text'] as const) : [])];
      const row = gutenbergBook(item, formats);
      if (!row || seen.has(row.btih)) return [];
      seen.add(row.btih);
      return [row];
    });
  const { parts, manifest } = writeCatalogue(out, books, {
    name: 'Project Gutenberg',
    about: 'Classics typed and proofread by volunteers, easy to read on any screen. In the public domain in the United States.',
    created,
    // The app’s own rule is a year. Gutenberg clears each book by itself, so there is none to state.
    rights: null,
  });
  const size = parts.reduce((n, p) => n + p.bytes, 0);
  console.log(`${books.length.toLocaleString('en-US')} of ${items.length.toLocaleString('en-US')} books · ${(size / 1e6).toFixed(1)} MB`);
  console.log(`manifest ${createHash('sha256').update(manifest).digest('hex')}`);
}
