// What to show for a search and its filters. Nothing here touches the page.
import { BUILT_IN, kindOf, kinds } from '../../catalogue/format.ts';
import type { Format, Kind } from '../../catalogue/format.ts';
import type { Question } from '../../catalogue/shelves.ts';
import type { FacetName, Order } from '../../catalogue/store.ts';
import type { BookRow, CatalogueInfo, Edition, Facets, IndexInfo, ListInfo, Message, PublicBook, View } from '../bridge.ts';
import { clean, languageName, plural } from './format.ts';
import { formatNames } from './formats.ts';
import { onlyKind } from './kinds.ts';

type Named = { key: string; name: string };
// Two kinds of source: one the reader added, and one from a private trial.
export type List = ListInfo & { available: number };
export type Indexer = IndexInfo | List;
export const isList = (indexer: Indexer | undefined): indexer is List => !!indexer && 'ready' in indexer;
export type PublicRow = PublicBook & { sources: Named[]; bytes?: number };
export type Book = Edition | PublicRow;
// Two kinds of book: those in the reader's lists, and texts from a private trial.
export const isPublic = <T extends { item?: string } | undefined>(book: T): book is Extract<T, { item: string }> => !!book?.item;
export type Library = Omit<View, 'indexes' | 'saved' | 'talked'> & { indexes: Indexer[]; saved: Book[]; talked: PublicRow[] };
// By what they are about.
export type Messages = ReadonlyMap<string, Message[]>;

export type Route = 'home' | 'browse' | 'saved' | 'sources' | 'forum' | 'profile' | 'about' | 'faq' | 'keep';
export type Sort = 'grouped' | 'talk' | 'title' | 'author' | 'new' | 'old' | 'size';
export type Choices = { author: string; local: boolean; talk: boolean; language: string; period: string; format: Format | '' };
export const noChoices: Choices = { author: '', local: false, talk: false, language: '', period: '', format: '' };
// Everything that decides which books are listed. `filter` is the key of one indexer.
// `kind` is the page of one kind of file, or nothing for all of them.
export type Scope = {
  library: Library;
  messages: Messages;
  route: Route;
  kind: Kind | '';
  filter: string;
  choices: Choices;
  query: string;
  sort: Sort;
};
// Rows of the reader's lists for the search in `key`, and how many match.
export type Found = { key: string; rows: PublicRow[]; total: number; stamp?: number | boolean; failed?: boolean; groups?: Facets };
export const nothingFound: Found = { key: '', rows: [], total: 0 };

export const labels: Record<Indexer['status'], string> = {
  verified: 'Available',
  unavailable: 'Unavailable',
  checking: 'Checking',
  cached: 'Saved copy',
  invalid: 'Failed its check',
  conflict: 'Two versions disagree',
  ready: 'Ready',
  loading: 'Loading',
  off: 'Turned off',
  network: 'Couldn’t be reached',
  integrity: 'Failed its check',
  format: 'Can’t be read',
  gone: 'Taken down',
  broken: 'Couldn’t be opened',
};

// Books saved before there were other lists can only be from this one.
export function publicRow(book: PublicBook, lists: readonly ListInfo[]): PublicRow {
  const sources = (book.lists ?? [BUILT_IN]).flatMap((key) => lists.find((l) => l.key === key) ?? []).map(({ key, name }) => ({ key, name }));
  const row: PublicRow = { ...book, sources };
  if (book.files) row.bytes = Object.values(book.files).reduce((n, f) => n + f.bytes, 0);
  return row;
}
const row = (book: BookRow, lists: readonly ListInfo[]): Book => (isPublic(book) ? publicRow(book, lists) : book);
export const receive = (view: View): Library => ({
  ...view,
  indexes: [...view.indexes, ...view.lists.map((list) => ({ ...list, available: list.on && list.status !== 'gone' ? list.ready : 0 }))],
  saved: view.saved.map((book) => row(book, view.lists)),
  talked: view.talked.map((book) => publicRow(book, view.lists)),
  // Also what the reader wrote with the same key somewhere else.
  talk: view.talk.map((m) => (m.author === view.me?.key ? { ...m, mine: true } : m)),
  topics: view.topics.map((m) => (m.author === view.me?.key ? { ...m, mine: true } : m)),
});
export function byBook(talk: readonly Message[]): Messages {
  const messages = new Map<string, Message[]>();
  for (const m of talk) for (const id of m.about) messages.set(id, [...(messages.get(id) ?? []), m]);
  return messages;
}

// A text from a private trial is always a book.
export const kindAs = (book: Book): Kind => (isPublic(book) ? kindOf(book) : 'book');
// What a list holds. Nothing means several kinds, or that nobody can say before all of it has loaded.
type Loading = Pick<ListInfo, 'mixed' | 'kinds' | 'ready' | 'count'>;
export const holds = ({ mixed, kinds: held, ready, count }: Loading): Kind | '' => (!mixed ? 'book' : ready < count ? '' : onlyKind(held));
export const holdsAll = (library: Library): Kind | '' => {
  const held = new Set([...library.lists.filter((l) => l.on).map(holds), ...(library.rows.length ? ['book' as const] : [])]);
  return held.size === 1 ? [...held][0] : '';
};
// How many files of each kind the reader can search now.
export const heldBy = ({ lists, rows }: Library): number[] =>
  kinds.map((kind, i) => lists.reduce((n, l) => n + (l.on ? (l.kinds[i] ?? 0) : 0), kind === 'book' ? rows.length : 0));
// The same with what has not loaded yet. Lists of nothing but books say how many there are.
export const offeredBy = (library: Library): number[] =>
  library.lists.reduce((held, l) => (l.on && !l.mixed ? held.with(0, held[0] - (l.kinds[0] ?? 0) + l.count) : held), heldBy(library));
// The lists that could still turn out to hold a kind, because some of their files have not loaded.
export const unread = (lists: readonly ListInfo[], kind: Kind): ListInfo[] => lists.filter((l) => l.on && (l.mixed || kind === 'book') && l.ready < l.count);
// What the web app would still fetch if the reader asks, unless none of it can be of this kind.
export const restOf = ({ catalogue, lists }: Library, kind: Kind | ''): number | undefined =>
  !kind || kind === 'book' || unread(lists, kind).length ? catalogue?.rest : undefined;

export const savedCopy = (library: Library, id: string): Book | undefined => library.saved.find((b) => b.id === id);
export const indexerFor = (library: Library, key: string): Indexer | undefined => library.indexes.find((i) => i.key === key);
// What messages call this book.
export const subjectId = (book: Book): string => (isPublic(book) ? book.item : 'gutenberg:' + book.pg);
export const messagesOn = (messages: Messages, book: Book): Message[] => messages.get(subjectId(book)) ?? [];
export const isBusy = ({ job }: Library): boolean => !!job && ['starting', 'connecting', 'receiving', 'seeding', 'stopping'].includes(job.phase);

export const listedBy = (b: Book): string => 'In ' + plural(b.sources.length, 'source');
// The year is 0 when nobody knows it.
export const byline = (b: Book): string => [b.author, b.year || ''].filter(Boolean).join(', ');
// The same four periods as the catalogue search.
export const periodNames = ['Before 1800', '1800 to 1849', '1850 to 1899', 'From 1900'];
const periodOf = (year: number) => (year ? inPeriod(year) : undefined);
const inPeriod = (year: number) => (year < 1800 ? 0 : year < 1850 ? 1 : year < 1900 ? 2 : 3);

export const wantsCatalogue = ({ library, route, filter, choices }: Scope): boolean =>
  !!library.catalogue &&
  !library.catalogue.failed &&
  (route === 'home' || route === 'browse') &&
  (!filter || library.lists.some((l) => l.key === filter)) &&
  !choices.talk &&
  !choices.local;

const orders: Partial<Record<Sort, Order>> = { title: 'title', author: 'author', new: 'new', old: 'old' };
export const question = ({ query, kind, choices, sort, filter }: Scope): Omit<Question, 'offset'> => ({
  text: query.trim(),
  language: choices.language,
  period: choices.period === '' ? '' : Number(choices.period),
  author: choices.author,
  format: choices.format,
  kind,
  list: filter,
  order: orders[sort] ?? 'used',
});
const PAGE = 60;
// The best matches come first, so each part that loads can move them.
const isRanked = ({ text, order }: ReturnType<typeof question>) => !!text && order === 'used';
const isFull = (rows: readonly unknown[], order: Order) => rows.length >= PAGE && order === 'used';
// The web app pauses after the most used books until someone asks for the rest.
const settled = ({ ready, complete, rest }: Pick<CatalogueInfo, 'ready' | 'complete' | 'rest'>) => complete || (rest ? ready : false);
// Which lists are on, and their order. Any change asks the question again.
const arrangement = (lists: readonly ListInfo[]) => lists.filter((l) => l.on && l.ready).map(({ key, created }) => key + ' ' + created);
// Books load most used first. A full first page in that order only needs a new
// total once loading stops. Other lists are asked for again as more books arrive.
export function questionKey(scope: Scope, found: Found): string {
  const asked = question(scope);
  const catalogue = scope.library.catalogue ?? { ready: 0, complete: false };
  return JSON.stringify([
    asked,
    arrangement(scope.library.lists),
    found.rows.length > PAGE && !isRanked(asked) ? found.stamp : isFull(found.rows, asked.order) ? settled(catalogue) : catalogue.ready,
  ]);
}
// The same question, asked again because more books have loaded.
export const isAgain = (key: string, before: Found): boolean => {
  const asked = (text: string) => JSON.stringify((JSON.parse(text) as unknown[]).slice(0, 2));
  return !!before.key && asked(before.key) === asked(key);
};
export function answer(asked: ReturnType<typeof question>, lists: ListInfo[], catalogue: CatalogueInfo, rows: PublicBook[], total: number, before: Found): Found {
  const stamp = isFull(rows, asked.order) ? settled(catalogue) : catalogue.ready;
  return { ...before, rows: rows.map((book) => publicRow(book, lists)), total, failed: false, stamp, key: JSON.stringify([asked, arrangement(lists), stamp]) };
}

// Every row that fits the search and the filters, except the one filter named here.
export type Skip = 'filter' | 'local' | 'talk' | FacetName;
export function matchedBooks({ library, messages, route, kind, filter, choices, query, sort }: Scope, skip?: Skip): Book[] {
  const terms = clean(query).split(' ');
  const own = choices.local ? library.saved.filter(isPublic) : [];
  // A search only finds a page of books at a time, so those with messages come from here.
  const talked = (choices.talk || sort === 'talk') && !choices.local ? library.talked : [];
  const rows = route === 'saved' ? library.saved : [...library.rows, ...own, ...talked];
  const results = rows.filter((b) => {
    if (kind && skip !== 'kind' && kindAs(b) !== kind) return false;
    if (filter && skip !== 'filter' && !b.sources.some((s) => s.key === filter)) return false;
    if (choices.author && skip !== 'author' && b.author !== choices.author) return false;
    if (choices.local && skip !== 'local' && !savedCopy(library, b.id)) return false;
    if (choices.language && skip !== 'language' && (isPublic(b) ? b.language : undefined) !== choices.language) return false;
    if (choices.format && skip !== 'format' && !(isPublic(b) ? b.formats.includes(choices.format) : choices.format === 'text')) return false;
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

export function described(b: Book, size: (n: number) => string): string {
  if (!isPublic(b)) return `Plain text, ${size(b.bytes)}, Gutenberg #${b.pg}`;
  const volume = b.volume && (b.kind ? b.volume : 'Volume ' + b.volume.replace(/^v(?:ol)?\.?\s*/i, ''));
  return [volume, b.language && languageName(b.language), b.formats.map((f) => formatNames[f][0]).join(', ')].filter(Boolean).join(' · ');
}
// Directories call a topic “/books/ - Books & Literature”. Readers only need its name.
export const topicName = (title: string): string => title.replace(/^\/[^/]*\/\s*[-–:]?\s*/, '') || title;

// Whether this post shares a source, and isn't a message.
export const isShared = ({ shared, topics }: Library, cid: string): boolean => shared.some((s) => s.cid === cid) || topics.some((m) => m.cid === cid && !!m.source);
