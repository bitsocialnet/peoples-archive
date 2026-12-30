// The state of the interface, and the few steps between a choice and the page.
import { useEffect } from 'react';
import { create } from 'zustand';
import type { Format, Kind } from '../catalogue/format.ts';
import { isFormat, kinds } from '../catalogue/format.ts';
import type { Asked, Bridge, Draft, Earlier, PublicBook } from './bridge.ts';
import {
  answer,
  byBook,
  indexerFor,
  isAgain,
  isPublic,
  matchedBooks,
  noChoices,
  nothingFound,
  publicRow,
  question,
  questionKey,
  receive,
  savedCopy,
  wantsCatalogue,
} from './lib/library.ts';
import type { Book, Choices, Found, Library, List, PublicRow, Route, Scope, Sort } from './lib/library.ts';
import { defaultForum, placeAt } from './lib/address.ts';
import type { ForumView } from './lib/address.ts';
import { applyLook, restoreLook, saveLook, systemDark } from './lib/look.ts';
import type { LayoutName, Look } from './lib/look.ts';

// The most rows one list shows before it asks for a narrower search.
export const ROW_LIMIT = 1200;

export type Dialog =
  | { kind: 'connection' }
  | { kind: 'add-collection'; address: string }
  | { kind: 'add-community' }
  | { kind: 'drop'; list: List }
  | { kind: 'share-collection'; list: List }
  | { kind: 'report-listing'; book: PublicRow }
  | { kind: 'directory-source' }
  | { kind: 'import-snapshot'; sourceId: string }
  | { kind: 'vote-slot'; sourceId: string; code: string }
  | { kind: 'connections' }
  | { kind: 'delete-profile' }
  | { kind: 'own-node' }
  // Signing up or logging in. With a draft, the reader was about to send it.
  | { kind: 'me'; draft?: Draft; step?: AccountStep }
  | { kind: 'log-out' }
  | { kind: 'forget' }
  | { kind: 'drop-earlier'; earlier: Earlier }
  | { kind: 'asked'; asked: Asked[] }
  | { kind: 'take-back'; cid: string }
  // Without a reason, a copy failed its check.
  | { kind: 'failure'; reason?: 'app' | 'window'; format?: Format }
  | { kind: 'proof'; book: Book; source: string }
  | { kind: 'share'; book: Book }
  | { kind: 'remove'; book: Book };
// Dialogs with something to fill in. They keep it when somebody closes them, which happens by mistake.
export function formKey(dialog: Dialog): string {
  if (dialog.kind === 'add-collection') return `${dialog.kind} ${dialog.address}`;
  if (dialog.kind === 'import-snapshot') return `${dialog.kind} ${dialog.sourceId}`;
  if (dialog.kind === 'vote-slot') return `${dialog.kind} ${dialog.sourceId} ${dialog.code}`;
  if (dialog.kind === 'share-collection') return `${dialog.kind} ${dialog.list.key}`;
  if (dialog.kind === 'report-listing') return `${dialog.kind} ${dialog.book.id}`;
  return ['me', 'add-community', 'directory-source', 'connections', 'connection', 'own-node'].includes(dialog.kind) ? dialog.kind : '';
}
// What the account dialog asks for. Without one, it goes on where the reader stopped.
export type AccountStep = 'join' | 'login' | 'second' | 'key' | 'other' | 'saved';
export type Reading = { book: Book; text: string; digest: string };

// What the results and details were last drawn from. While the catalogue looks
// for an answer, which takes a few milliseconds, they stay as they are.
export type Shown = Scope & {
  layout: LayoutName;
  opened: boolean;
  found: Found;
  // Whether the built-in catalogue is part of the list.
  searched: boolean;
  books: Book[];
  book?: Book;
  selection: string;
  // The publisher whose offer of the chosen edition is used.
  source: string;
  matches: number;
  filters: boolean;
};

export type App = {
  // The web app cannot run a Bitsocial node, and keeps its books in the browser.
  mac: boolean;
  library: Library | null;
  route: Route;
  kind: Kind | '';
  forum: ForumView;
  // On the Sources page: what others share, and not the reader's own sources.
  discover: boolean;
  // Whose profile is open. Empty is the reader's own.
  person: string;
  filter: string;
  choices: Choices;
  query: string;
  sort: Sort;
  selection: string;
  source: string;
  opened: boolean;
  // The files chosen since the app was opened. Their titles change colour, like visited links.
  // Nothing keeps this list, because it says what somebody looked at.
  seen: ReadonlySet<string>;
  // A book opened from the home page, which can be far down the list behind it.
  visited: Book | null;
  classics: PublicRow[];
  // A few files of the other kinds, for the front page.
  others: PublicRow[];
  // The format to offer first.
  format: Format;
  found: Found;
  shown: Shown | null;
  look: Look;
  dark: boolean;
  settings: boolean;
  dialog: Dialog | null;
  // Closed before they were finished. They stay on the page, hidden, until the reader goes to another one.
  kept: Dialog[];
  reading: Reading | null;
  finding: boolean;
};

const preferred = localStorage.getItem('format');
const initialPlace = window.archive ? null : placeAt(location.hash);
export const useApp = create<App>(() => ({
  mac: !!window.archive,
  library: null,
  route: initialPlace?.route ?? 'browse',
  kind: initialPlace?.kind ?? '',
  forum: initialPlace?.forum ?? defaultForum,
  discover: initialPlace?.discover ?? false,
  person: initialPlace?.person ?? '',
  filter: '',
  choices: noChoices,
  query: '',
  sort: 'grouped',
  selection: '',
  source: '',
  opened: false,
  seen: new Set<string>(),
  visited: null,
  classics: [],
  others: [],
  format: isFormat(preferred) ? preferred : window.archive ? 'pdf' : 'epub',
  found: nothingFound,
  shown: null,
  look: restoreLook(),
  dark: systemDark.matches,
  settings: false,
  dialog: null,
  kept: [],
  reading: null,
  finding: false,
}));
export const app = useApp.getState;
export const useSeen = (id: string): boolean => useApp((s) => s.seen.has(id));

// Filled in once by start(), before anything can be asked.
export let bridge: Bridge;

const scopeOf = ({ route, kind, filter, choices, query, sort }: App, library: Library): Scope => ({
  library,
  messages: byBook(library.talk),
  route,
  // The front page finds its classics and periods among the books.
  kind: route === 'home' ? 'book' : kind,
  filter: indexerFor(library, filter) ? filter : '',
  choices,
  query,
  sort: route === 'home' ? 'grouped' : sort,
});
const isPending = (scope: Scope, found: Found) => wantsCatalogue(scope) && found.key !== questionKey(scope, found);

function show(state: App, scope: Scope): App {
  const { route, kind, library, messages, filter, choices, query } = scope;
  const { found, opened, look, visited } = state;
  const searched = wantsCatalogue(scope);
  const matched = route === 'sources' || route === 'forum' || route === 'profile' || route === 'about' || route === 'faq' || route === 'keep' ? [] : matchedBooks(scope);
  const everything = !query.trim() && !choices.language && !choices.format && choices.period === '' && !choices.author;
  // While one list loads, its size is newer than the last answer. Several may share books, so only a search can tell.
  const only = library.lists.filter((l) => l.on && l.ready);
  const loadedOf = ({ ready, kinds: held }: Library['lists'][number]) => (kind ? (held[kinds.indexOf(kind)] ?? 0) : ready);
  const catalogue = !searched ? 0 : everything && only.length === 1 ? loadedOf(only[0]) : found.total;
  // Books with messages can come first. The search finds them too.
  const first = new Set(searched ? matched.map((b) => b.id) : []);
  const listed = searched ? [...matched, ...found.rows.filter((b) => !first.has(b.id))] : matched;
  // Only until something is asked: a search or a filter may not fit it.
  const isApart = searched && everything && !filter && !!visited && visited.id === state.selection && !listed.some((b) => b.id === visited.id);
  const books = isApart ? [visited, ...listed] : listed;
  const book = books.find((b) => b.id === state.selection) ?? books[0];
  const selection = (route === 'sources' ? library.indexes.find((i) => i.key === state.selection)?.key : book?.id) ?? '';
  let { source } = state;
  if (book && !book.item) {
    // The copy on this Mac keeps the source it came from.
    const { sources } = savedCopy(library, book.id) ?? book;
    source = (sources.find((s) => s.key === (filter || source)) ?? sources[0]).key;
  }
  const shown: Shown = {
    ...scope,
    messages,
    layout: look.layout,
    opened,
    found,
    searched,
    books,
    book,
    selection,
    source,
    matches: (searched ? matched.filter((b) => !isPublic(b)) : matched).length + catalogue,
    filters: (route === 'browse' || route === 'saved') && look.layout === 'list' && !opened && (searched || library.rows.length + library.saved.length > 0),
  };
  return { ...state, filter, selection, source, shown };
}

const without = (kept: Dialog[], dialog: Dialog) => kept.filter((k) => formKey(k) !== formKey(dialog));
// The reader closed the dialog.
export function dismiss(): void {
  const { dialog, kept } = app();
  if (!dialog) return;
  const key = formKey(dialog);
  commit({ dialog: null, kept: key && !finished.has(key) ? [...without(kept, dialog), dialog] : without(kept, dialog) });
}
// The form did what it was for, perhaps after the reader closed it.
export function finish(form: Dialog): void {
  const { dialog, kept } = app();
  commit({ kept: without(kept, form), ...(dialog && formKey(dialog) === formKey(form) && { dialog: null }) });
}
// For a form that says it is done in its own dialog, and is empty the next time.
const finished = new Set<string>();
export function useFinished(form: Dialog, done: boolean): void {
  const key = formKey(form);
  useEffect(() => {
    if (done) finished.add(key);
    return () => void finished.delete(key);
  }, [key, done]);
}

// A form that another dialog replaces is over, unless a community only asks something first.
function keptAfter({ dialog: next, kept }: Partial<App>): Dialog[] {
  const { dialog, kept: before } = app();
  if (kept) return kept;
  if (next === undefined || !dialog || !formKey(dialog) || (next && formKey(next) === formKey(dialog))) return before;
  return next?.kind === 'asked' ? [...without(before, dialog), dialog] : without(before, dialog);
}
export function commit(patch: Partial<App>): void {
  const state = { ...app(), ...patch, kept: keptAfter(patch) };
  const { library, found } = state;
  if (!library) {
    useApp.setState(state);
    return;
  }
  const scope = scopeOf(state, library);
  const pending = isPending(scope, found);
  // The first answer has nothing to stand in for it, so the empty page is drawn.
  const next = pending && found.key ? { ...state, filter: scope.filter } : show(state, scope);
  useApp.setState(next);
  if (pending) void ask(scope);
  else if (next.shown?.searched && isCounting(next.shown)) void count(scope);
}

// The filters need every count, and the row of kinds only its own.
const isCounting = ({ filters, route }: Shown) => filters || route === 'home' || route === 'browse';
let asking = '';
let counted = '';
async function ask(scope: Scope) {
  const key = questionKey(scope, app().found);
  if (asking === key) return;
  asking = key;
  const { catalogue, lists } = scope.library;
  const asked = question(scope);
  // As many books as are on the page already, and the chosen one wherever it is now, so that nobody loses their place.
  const again = isAgain(key, app().found);
  const wanted = again ? app().found.rows.length : 1;
  const isMissing = () => {
    const { selection, found } = app();
    return again && rows.length < ROW_LIMIT && found.rows.some((b) => b.id === selection) && !rows.some((b) => b.id === selection);
  };
  const rows: PublicBook[] = [];
  let total = 0;
  let result: Awaited<ReturnType<Bridge['search']>>;
  do {
    result = await bridge.search({ ...asked, offset: rows.length }).catch(() => false as const);
    if (asking !== key || !catalogue) return;
    if (result) {
      rows.push(...result.rows);
      total = result.total;
    }
  } while (result && result.rows.length && (rows.length < wanted || isMissing()));
  asking = '';
  const { shown, found: before } = app();
  const found = answer(asked, lists, catalogue, rows, total, before);
  // Counts stay until the next ones arrive, but only while they are kept up to date.
  const groups = shown && isCounting(shown) ? found.groups : undefined;
  // With some of the books, the end of the page asks for the rest.
  commit({ found: { ...found, failed: !result && !rows.length, groups } });
}
// The counts by period, language and author can take longer than the books, so they follow separately.
async function count(scope: Scope) {
  const { shown, found: asked } = app();
  const only = shown?.filters || scope.route === 'home' ? undefined : ('kind' as const);
  const wanted = asked.key + (only ?? '');
  if (counted === wanted) return;
  counted = wanted;
  const groups = await bridge.facets(question(scope), only).catch(() => false as const);
  const { found } = app();
  if (found.key === asked.key && groups) commit({ found: { ...found, groups } });
}
// Counts belong to one page. Another page starts without them, not with old numbers.
export function withoutCounts(): Found {
  counted = '';
  return { ...app().found, groups: undefined };
}
// Called near the end of a list.
export async function more(): Promise<void> {
  const { shown } = app();
  if (!shown || asking) return;
  const { key, rows, total } = app().found;
  if (!shown.searched || rows.length >= Math.min(total, ROW_LIMIT)) return;
  asking = key;
  // Books that have moved down since the last page are here already. A page of nothing else is passed over.
  const here = new Set(rows.map(({ id }) => id));
  let offset = rows.length;
  let next: PublicBook[] = [];
  let result: Awaited<ReturnType<Bridge['search']>>;
  do {
    result = await bridge.search({ ...question(shown), offset }).catch(() => false as const);
    if (asking !== key) return;
    if (!result) break;
    offset += result.rows.length;
    next = result.rows.filter(({ id }) => !here.has(id));
  } while (result.rows.length && !next.length);
  asking = '';
  if (!result || !next.length) return;
  commit({ found: { ...app().found, rows: [...rows, ...next.map((book) => publicRow(book, shown.library.lists))], total: result.total } });
}

export function restyle(change: Partial<Look>): void {
  const look = { ...app().look, ...change };
  saveLook(look);
  applyLook(look, app().dark);
  commit({ look });
}

// The Mac app opens on the home page once there is something to search.
const firstPage = ({ saved, connected, catalogue, rows }: Library): Route =>
  saved.length && !connected && !catalogue ? 'saved' : catalogue || rows.length ? 'home' : 'browse';
export async function start(to: Bridge): Promise<void> {
  bridge = to;
  systemDark.addEventListener('change', () => {
    applyLook(app().look, systemDark.matches);
    commit({ dark: systemDark.matches });
  });
  bridge.onChange((view) => commit({ library: receive(view) }));
  const view = await bridge.view();
  const state = app();
  if (state.library) return;
  const library = receive(view);
  commit({
    library,
    ...(state.mac && { route: firstPage(library) }),
    sort: state.look.layout === 'conversation' ? 'talk' : 'grouped',
  });
}
