// What a torrent or a folder holds, from the names of its files. Nothing here touches the network or the disk.
import { endingOf, formatNames, formatOf, formatsOf, isKind, isListedFile, kindOfFormat, validBook } from '../catalogue/format.ts';
import type { Book, Format, Kind, ListedFile } from '../catalogue/format.ts';
import { language, title } from '../catalogue/text.ts';
import { pathIn } from '../src/lib/torrent.ts';
import type { Torrent } from '../src/lib/torrent.ts';

export const DETAILS = ['file', 'title', 'author', 'year', 'language', 'volume', 'kind'] as const;
export type Details = Record<(typeof DETAILS)[number], string>;

// "Jane Austen - Emma (1816)" says who, what and when. Other names become the title.
function read(name: string) {
  const [, before, year = ''] = /^(.*?)\s*[([](1[4-9]\d\d|20\d\d)[)\]]\s*$/.exec(name) ?? [undefined, name];
  const [by, ...rest] = before.split(/\s+[-–—]\s+/);
  return { title: rest.join(' - ') || by, author: rest.length ? by : '', year };
}
export function guess(file: string, kind: Kind = 'book'): Details {
  const [name, folder = ''] = file.replaceAll('_', ' ').split('/').reverse();
  if (kind !== 'music') return { file, ...read(name), language: '', volume: '', kind };
  // "Scott Joplin - Piano Rags (1902)/01 - The Entertainer" names the piece, and its folder the rest.
  const piece = read(name.replace(/^(?:0\d{1,2}(?!\d)|\d{1,3}(?=\s*[-–—.)]))\s*[-–—.)]?\s*(?=\S)/, ''));
  const album = read(folder);
  return { file, title: piece.title, author: piece.author || album.author, year: piece.year || album.year, language: '', volume: album.title, kind };
}

// When files share a name, the first of these says what they are. A picture next to a book is its cover.
const first: readonly Kind[] = ['film', 'music', 'book', 'software', 'image'];
const isArtwork = (name: string) => /^(?:cover|folder|front|back|poster|artwork|thumb(?:nail)?s?|album ?art.*|.*itemimage|.*_ia_thumb)$/i.test(name);
const isNote = (name: string) => /^(?:read ?me|licen[cs]e|info|notes?|changelog|copying)$/i.test(name);
const split = (path: string): [folder: string, name: string] => [path.slice(0, path.lastIndexOf('/') + 1), path.slice(path.lastIndexOf('/') + 1)];

export type Item = { stem: string; kind: Kind; files: ListedFile[] };
// Files that differ only in their ending are one thing in several formats. `skipped` can't be listed.
export function itemsIn(files: readonly { path: string; bytes: number }[]): { items: Item[]; skipped: string[] } {
  const stems = new Map<string, ListedFile[]>();
  const skipped: string[] = [];
  for (const { path, bytes } of files) {
    const format = formatOf(path);
    if (!format) continue;
    const stem = stemOf({ format, path });
    const others = stems.get(stem) ?? [];
    if (!isListedFile({ format, path, bytes }) || others.some((f) => f.format === format)) skipped.push(path);
    else stems.set(stem, [...others, { format, path, bytes }]);
  }
  const items = [...stems].map(([stem, listed]): Item => {
    const kind = first.find((k) => listed.some((f) => f.format !== 'text' && kindOfFormat(f.format) === k)) ?? 'book';
    const own = listed.filter((f) => formatsOf[kind].includes(f.format));
    return { stem, kind, files: own.sort((a, b) => formatNames.indexOf(a.format) - formatNames.indexOf(b.format)) };
  });
  // Artwork and notes that come with something else are not listed by themselves.
  const beside = new Map<string, Set<Kind>>();
  for (const { stem, kind } of items) beside.set(split(stem)[0], (beside.get(split(stem)[0]) ?? new Set()).add(kind));
  const isExtra = ({ stem, kind, files: [file, ...more] }: Item) => {
    const [folder, name] = split(stem);
    const others = beside.get(folder) ?? new Set();
    if (kind === 'image') return isArtwork(name) && others.size > 1;
    return file.format === 'text' && !more.length && (isNote(name) ? items.length > 1 : ['music', 'film', 'software'].some((k) => others.has(k as Kind)));
  };
  return { items: items.filter((item) => !isExtra(item)).sort((a, b) => (a.stem < b.stem ? -1 : 1)), skipped };
}
// The files of a folder that belong in a torrent. The ones that can't be listed stay in, so that somebody hears about them.
// Hidden files, and everything in hidden folders, are nobody else's business.
export function shareable<T extends { path: string; bytes: number }>(files: readonly T[]): T[] {
  const { items, skipped } = itemsIn(files.filter((f) => !/(?:^|\/)\./.test(f.path)));
  const wanted = new Set([...items.flatMap((item) => item.files.map((f) => f.path)), ...skipped]);
  return files.filter((f) => wanted.has(f.path));
}
// The name that the files of one thing share.
export const stemOf = ({ format, path }: { format: Format; path: string }): string => path.slice(0, -(endingOf(format, path)?.length ?? 0) || undefined);

export type Kept = { books: Book[]; details: Details[]; skipped: string[] };
// What is in a torrent that archive.org did not make. `known` is what its publisher says about each one.
export function booksIn(torrent: Torrent, known: ReadonlyMap<string, Partial<Details>> = new Map()): Kept {
  const { btih, files } = torrent;
  const { items, skipped } = itemsIn(files.map((file) => ({ path: pathIn(torrent, file), bytes: file.bytes })));
  const books: Book[] = [];
  const details: Details[] = [];
  for (const item of items) {
    const said = { ...guess(item.stem, item.kind), ...known.get(item.stem) };
    const kind = isKind(said.kind) ? said.kind : item.kind;
    const book: Book = {
      id: items.length > 1 ? `${btih}.${books.length + 1}` : btih,
      title: title(said.title),
      // The reader sees the name as the publisher wrote it.
      author: said.author.normalize('NFC').trim().slice(0, 200).trim(),
      volume: said.volume.normalize('NFC').trim().slice(0, 40).trim(),
      year: Number(said.year) || 0,
      language: language(said.language),
      btih,
      formats: item.files.map((f) => f.format),
      files: item.files,
      ...(kind !== 'book' && { kind }),
    };
    details.push({ ...said, kind });
    if (validBook(book)) books.push(book);
    else skipped.push(item.stem);
  }
  return { books, details, skipped };
}
