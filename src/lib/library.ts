// What to show for a search and its filters. Nothing here touches the page.
import type { FacetName, Filters, Order } from '../../catalogue/store.ts';
import type { BookRow, CatalogueInfo, Edition, Facets, IndexInfo, Message, PublicBook, View } from '../bridge.ts';
import { clean, languageName, plural } from './format.ts';

// The catalogue that comes with the app has no publisher key, so it gets a fixed one.
export const BUILT_IN = 'archive.org';
type Named = { key: string; name: string };
type BuiltIn = Named & { status: 'included'; available: number; count: number };
export type Indexer = IndexInfo | BuiltIn;
export type PublicRow = PublicBook & { sources: Named[]; bytes?: number };
export type Book = Edition | PublicRow;
// Two kinds of book: scanned ones from the built-in catalogue, and texts that indexers list.
export const isPublic = <T extends { item?: string } | undefined>(book: T): book is Extract<T, { item: string }> => !!book?.item;
export type Library = Omit<View, 'indexes' | 'saved'> & { indexes: Indexer[]; saved: Book[] };
export type Messages = ReadonlyMap<number, Message[]>;

export type Route = 'home' | 'browse' | 'saved' | 'indexes';
export type Sort = 'grouped' | 'talk' | 'title' | 'author' | 'new' | 'old' | 'size';
export type Choices = { author: string; local: boolean; talk: boolean; language: string; period: string };
export const noChoices: Choices = { author: '', local: false, talk: false, language: '', period: '' };
// Everything that decides which books are listed. `filter` is the key of one indexer.
export type Scope = {
  library: Library;
  messages: Messages;
  route: Route;
  filter: string;
  choices: Choices;
  query: string;
  sort: Sort;
};
// Rows of the built-in catalogue for the search in `key`, and how many match.
export type Found = { key: string; rows: PublicRow[]; total: number; stamp?: number | boolean; failed?: boolean; groups?: Facets };
export const nothingFound: Found = { key: '', rows: [], total: 0 };

export const labels: Record<Indexer['status'], string> = {
  verified: 'Available',
  unavailable: 'Unavailable',
  checking: 'Checking',
  cached: 'Saved index',
  invalid: 'Invalid catalogue',
  conflict: 'Conflicting revisions',
  included: 'Included with the app',
};

const builtIn = (c: CatalogueInfo): BuiltIn => ({ key: BUILT_IN, name: 'Internet Archive', status: 'included', available: c.ready, count: c.count });
export function publicRow(book: PublicBook): PublicRow {
  const row: PublicRow = { ...book, sources: [{ key: BUILT_IN, name: 'Internet Archive' }] };
  if (book.files) row.bytes = Object.values(book.files).reduce((n, f) => n + f.bytes, 0);
  return row;
}
const row = (book: BookRow): Book => (isPublic(book) ? publicRow(book) : book);
export const receive = (view: View): Library => ({
  ...view,
  indexes: view.catalogue ? [...view.indexes, builtIn(view.catalogue)] : view.indexes,
  saved: view.saved.map(row),
});
export function byBook(talk: readonly Message[]): Messages {
  const messages = new Map<number, Message[]>();
  for (const m of talk) for (const pg of m.about) messages.set(pg, [...(messages.get(pg) ?? []), m]);
  return messages;
}

export const savedCopy = (library: Library, id: string): Book | undefined => library.saved.find((b) => b.id === id);
export const indexerFor = (library: Library, key: string): Indexer | undefined => library.indexes.find((i) => i.key === key);
export const messagesOn = (messages: Messages, book: Book): Message[] => (isPublic(book) ? undefined : messages.get(book.pg)) ?? [];
export const isBusy = ({ job }: Library): boolean => !!job && ['starting', 'connecting', 'receiving', 'seeding', 'stopping'].includes(job.phase);

export const listedBy = (b: Book): string => (isPublic(b) ? 'Built-in catalogue' : 'Listed by ' + plural(b.sources.length, 'indexer'));
export const byline = (b: Book): string => (b.author ? b.author + ', ' : '') + b.year;
// The same four periods as the catalogue search.
export const periodNames = ['Before 1800', '1800 to 1849', '1850 to 1899', 'From 1900'];
const periodOf = (year: number) => (year < 1800 ? 0 : year < 1850 ? 1 : year < 1900 ? 2 : 3);

export const wantsCatalogue = ({ library, route, filter, choices }: Scope): boolean =>
  !!library.catalogue && !library.catalogue.failed && (route === 'home' || route === 'browse') && (!filter || filter === BUILT_IN) && !choices.talk && !choices.local;

const orders: Partial<Record<Sort, Order>> = { title: 'title', author: 'author', new: 'new', old: 'old' };
export const question = ({ query, choices, sort }: Scope): Filters & { order: Order } => ({
  text: query.trim(),
  language: choices.language,
  period: choices.period === '' ? '' : Number(choices.period),
  author: choices.author,
  order: orders[sort] ?? 'used',
});
const PAGE = 60;
const isFull = (rows: readonly unknown[], order: Order) => rows.length >= PAGE && order === 'used';
// The web app pauses after the most used books until someone asks for the rest.
const settled = ({ ready, complete, rest }: Pick<CatalogueInfo, 'ready' | 'complete' | 'rest'>) => complete || (rest ? ready : false);
// Books load most used first. A full first page in that order only needs a new
// total once loading stops. Other lists are asked for again as more books arrive.
export function questionKey(scope: Scope, found: Found): string {
  const asked = question(scope);
  const catalogue = scope.library.catalogue ?? { ready: 0, complete: false };
  return JSON.stringify([asked, found.rows.length > PAGE ? found.stamp : isFull(found.rows, asked.order) ? settled(catalogue) : catalogue.ready]);
}
export function answer(asked: ReturnType<typeof question>, catalogue: CatalogueInfo, rows: PublicBook[], total: number, before: Found): Found {
  const stamp = isFull(rows, asked.order) ? settled(catalogue) : catalogue.ready;
  return { ...before, rows: rows.map(publicRow), total, failed: false, stamp, key: JSON.stringify([asked, stamp]) };
}

export function matchedIndexers({ library, query }: Scope): Indexer[] {
  const terms = clean(query).split(' ');
  return library.indexes.filter((i) => {
    const search = clean([i.name, i.key, i.status === 'included' ? '' : i.cid, labels[i.status]].join(' '));
    return terms.every((t) => search.includes(t));
  });
}

// Every row that fits the search and the filters, except the one filter named here.
export type Skip = 'filter' | 'local' | 'talk' | FacetName;
export function matchedBooks({ library, messages, route, filter, choices, query, sort }: Scope, skip?: Skip): Book[] {
  const terms = clean(query).split(' ');
  const own = choices.local ? library.saved.filter(isPublic) : [];
  const rows = route === 'saved' ? library.saved : [...library.rows, ...own];
  const results = rows.filter((b) => {
    if (filter && skip !== 'filter' && !b.sources.some((s) => s.key === filter)) return false;
    if (choices.author && skip !== 'author' && b.author !== choices.author) return false;
    if (choices.local && skip !== 'local' && !savedCopy(library, b.id)) return false;
    if (choices.language && skip !== 'language' && (isPublic(b) ? b.language : undefined) !== choices.language) return false;
    if (choices.period !== '' && skip !== 'period' && periodOf(b.year) !== Number(choices.period)) return false;
    if (choices.talk && skip !== 'talk' && !messagesOn(messages, b).length) return false;
    const search = clean(
      [b.title, b.author, b.year, ...(isPublic(b) ? [b.item, b.volume] : [b.pg, 'gutenberg pg txt', b.sha256]), ...b.sources.map((s) => s.name)].join(' '),
    );
    return terms.every((t) => search.includes(t));
  });
  const sizes = new Map<string, number>();
  for (const { title } of results) sizes.set(title, 1 + (sizes.get(title) ?? 0));
  const size = (b: Book) => sizes.get(b.title) ?? 0;
  const last = (b: Book) => messagesOn(messages, b).at(-1)?.timestamp ?? 0;
  return results.sort((a, b) => {
    if (sort === 'new') return b.year - a.year;
    if (sort === 'old') return a.year - b.year;
    if (sort === 'size') return (a.bytes ?? 0) - (b.bytes ?? 0);
    if (sort === 'author') return a.author.localeCompare(b.author) || a.year - b.year;
    if (sort === 'talk' && last(a) !== last(b)) return last(b) - last(a);
    if (sort === 'grouped' && size(a) !== size(b)) return size(b) - size(a);
    return a.title.localeCompare(b.title) || b.year - a.year;
  });
}

export function kindOf(b: Book, size: (n: number) => string): string {
  if (!isPublic(b)) return `Plain text, ${size(b.bytes)}, Gutenberg #${b.pg}`;
  const volume = b.volume && 'Volume ' + b.volume.replace(/^v(?:ol)?\.?\s*/i, '');
  return [volume, b.language && languageName(b.language)].filter(Boolean).join(', ') || 'Scanned book';
}
