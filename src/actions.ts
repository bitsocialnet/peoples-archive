// What the buttons and keys do.
import { flushSync } from 'react-dom';
import type { Format, Kind } from '../catalogue/format.ts';
import type { Browser, Desktop } from './bridge.ts';
import { addressOf, communityAt, defaultForum, placeAt } from './lib/address.ts';
import type { ForumView } from './lib/address.ts';
import { trackArchiveAction } from './lib/analytics/index.ts';
import { pickFormat } from './lib/formats.ts';
import { indexerFor, isBusy, isList, isPublic, kindAs, noChoices, savedCopy } from './lib/library.ts';
import type { Book, Choices, Route, Sort } from './lib/library.ts';
import { app, bridge, commit, useApp, withoutCounts } from './store.ts';
import type { AccountStep, App } from './store.ts';
import { closeDialog } from './writing.ts';

const $ = (id: string) => document.getElementById(id);
// For steps that then move the focus or scroll in the changed page.
const commitNow = (patch: Partial<App>): void => flushSync(() => commit(patch));
const mac = (): Desktop => {
  if (!bridge.desktop) throw Error('Only the Mac app can do this');
  return bridge.desktop;
};
const browser = (): Browser => {
  if (!bridge.browser) throw Error('Only the web app can do this');
  return bridge.browser;
};

// The same width as in style.css.
const isPhone = () => !app().mac && window.matchMedia('(max-width: 760px)').matches;

export function toTop(): void {
  for (const id of ['results', 'detail', 'view']) $(id)?.scrollTo(0, 0);
}
export function go(route: Route, change: Partial<App> = {}): void {
  const { kind = '', person = '', discover = false, forum = route === 'forum' ? defaultForum : app().forum } = change;
  const place = addressOf({ route, kind, person, discover, ...(route === 'forum' && { forum }) });
  const isElsewhere = place !== addressOf(app());
  if (!app().mac && addressOf(placeAt(location.hash)) !== place) history.pushState(null, '', place);
  toTop();
  commitNow({
    route,
    kind: '',
    ...(route === 'forum' && { forum }),
    person: '',
    discover: false,
    filter: '',
    selection: '',
    source: '',
    choices: noChoices,
    opened: false,
    query: '',
    ...(isElsewhere && { kept: [] }),
    ...((route !== app().route || kind !== app().kind) && { found: withoutCounts() }),
    ...change,
  });
}
export function openForum(forum: ForumView): void {
  commit({ settings: false, dialog: null });
  go('forum', { forum });
}
export function search(): void {
  const { dialog, settings, reading, route } = app();
  if (dialog || settings) return;
  if (reading) commitNow({ finding: true });
  const field = $(reading ? 'find' : route === 'home' ? 'home-query' : 'query');
  if (!(field instanceof HTMLInputElement)) return;
  field.focus();
  field.select();
}
// Titles that the reader has opened look different.
const opening = (id: string): Partial<App> => (!id || app().seen.has(id) ? {} : { seen: new Set([...app().seen, id]) });
export function choose(id: string, focus = false): void {
  commitNow({ selection: id, ...(id === app().selection ? {} : { source: '' }), ...opening(id) });
  $('detail')?.scrollTo(0, 0);
  const row = $('results')?.querySelector<HTMLElement>('[aria-pressed=true]');
  if (focus) row?.focus({ preventScroll: true });
  row?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  // Shelves show the chosen book at the top, so a click on a lower shelf goes there.
  if (app().look.layout === 'shelves' && !focus) $('view')?.scrollTo(0, 0);
}
function showRecord(opened: boolean): void {
  commitNow({ opened });
  choose(app().selection, !opened);
  if (opened) $('detail')?.querySelector<HTMLElement>('[data-action=shut]')?.focus();
}
export function hideFind(): void {
  commitNow({ finding: false });
  $('pages')?.focus({ preventScroll: true });
}
export function closeReader(): void {
  commitNow({ reading: null, finding: false });
  $('view')?.querySelector<HTMLElement>('[data-action=read]')?.focus({ preventScroll: true });
}
const sortBy = (sort: Sort): void => {
  toTop();
  commit({ sort });
};
const failure = () => commit({ dialog: { kind: 'failure' } });

async function read(book: Book, isWanted = () => true) {
  const text = await (isPublic(book) ? bridge.readItem(book.item) : mac().read(book.id));
  if (!isWanted()) return;
  if (!text) return failure();
  const { library } = app();
  const copy = library ? savedCopy(library, book.id) : undefined;
  const digest = isPublic(copy) ? copy.files?.text?.sha256 : copy?.sha256;
  commitNow({ reading: { book, text, digest: digest ?? book.id }, finding: false, ...opening(book.id) });
}

async function moveList(key: string, by: number) {
  const { lists } = app().library ?? { lists: [] };
  await bridge.move(key, lists.findIndex((l) => l.key === key) + by);
}

export const placeOf = ({ list, n }: { list?: string; n?: number }) => (list && n ? { list, n } : undefined);
const fetchBook = (book: Book, format?: Format) => {
  trackArchiveAction('file_action', { action: 'download', kind: kindAs(book) });
  return isPublic(book) ? bridge.fetch(book.id, placeOf(book), format ?? pickFormat(book.formats, app().format) ?? 'text') : mac().download(book.id, app().source);
};
async function openFile(item: string, format: Format) {
  if (bridge.browser) {
    if (!(await browser().openItem(item))) commit({ dialog: { kind: 'failure', reason: 'window' } });
    return;
  }
  const opened = await mac().openItem(item, format);
  if (opened !== true) commit({ dialog: { kind: 'failure', ...(opened === 'app' && { reason: 'app', format }) } });
}
// Once this is true of the app.
const until = (isTrue: (state: App) => boolean): Promise<void> =>
  new Promise((resolve) => {
    if (isTrue(app())) return resolve();
    const stop = useApp.subscribe((state) => {
      if (!isTrue(state)) return;
      stop();
      resolve();
    });
  });
const hasText = (id: string): boolean => {
  const { library } = app();
  const copy = library ? savedCopy(library, id) : undefined;
  return isPublic(copy) && !!copy.files?.text;
};
function visit(id: string): void {
  const { library, found, classics, others } = app();
  // A book that people talk about may be far down the list. Then those books are the list.
  const talk = !found.rows.some((b) => b.id === id) && !!library?.talked.some((b) => b.id === id);
  const pick = [...classics, ...others].find((b) => b.id === id);
  if (library && savedCopy(library, id)) go('saved', { selection: id, sort: 'grouped' });
  else if (pick) go('browse', { kind: kindAs(pick), selection: id, sort: 'grouped', visited: pick });
  else go('browse', { selection: id, sort: talk ? 'talk' : 'grouped', choices: { ...noChoices, talk } });
  showRecord(true);
}
const actions = {
  route: (value) => go(value as Route),
  browse: () => go('browse'),
  // The page of one kind of file. In a search or among saved files, it only narrows those down.
  kind: (value) => {
    const { route, query, choices, filter } = app();
    const kind = value as Kind | '';
    if (route === 'saved') go('saved', { kind, query });
    else go('browse', { kind, query, filter, choices: { ...noChoices, language: choices.language, period: choices.period, author: choices.author } });
  },
  tab: (kind) => go('browse', { kind: kind as Kind }),
  home: () => go('home'),
  // From the home page straight to one book, with the list it came from behind it.
  visit: (id) => visit(id),
  period: (period) => go('browse', { kind: 'book', choices: { ...noChoices, period } }),
  unset: (name) => {
    const { choices } = app();
    toTop();
    commit({ choices: { ...choices, [name]: noChoices[name as keyof Choices] } });
  },
  filter: (key) => {
    const { library } = app();
    if (library && indexerFor(library, key)?.available) go('browse', { filter: key });
    else {
      go('sources', { selection: key });
      $('results')?.querySelector('[data-selected]')?.scrollIntoView({ block: 'center' });
    }
  },
  select: (id) => {
    choose(id);
    // A phone has no room for the details next to the results, so they open as a page.
    if (isPhone()) showRecord(true);
  },
  open: () => showRecord(true),
  shut: () => showRecord(false),
  get: async (_, book) => {
    showRecord(true);
    if (book) await fetchBook(book);
  },
  fetch: async (format, book) => {
    if (book) await fetchBook(book, format as Format);
  },
  download: async (_, book) => {
    if (book) await fetchBook(book);
  },
  'open-file': async (format, book) => {
    if (isPublic(book)) await openFile(book.item, format as Format);
  },
  read: async (_, book) => {
    if (!book) return;
    trackArchiveAction('file_action', { action: 'read', kind: kindAs(book) });
    if (!isPublic(book) || hasText(book.id)) return read(book);
    // The text is small, so it arrives in seconds and then opens by itself, if the reader is still here.
    showRecord(true);
    const before = app().library?.job;
    if (!(await fetchBook(book, 'text'))) return;
    // However it went: `job` is then about this transfer, and no longer under way.
    await until(({ library }) => !!library && library.job !== before && library.job?.id === book.id && !isBusy(library));
    const isHere = () => {
      const { selection, opened, dialog, settings, reading } = app();
      return selection === book.id && opened && !dialog && !settings && !reading;
    };
    if (hasText(book.id) && isHere()) await read(book, isHere);
  },
  reveal: async (_, book) => {
    if (!book) return;
    if (!(await (isPublic(book) ? mac().revealItem(book.item, book.formats.find((f) => book.files?.[f]) ?? 'text') : mac().reveal(book.id)))) failure();
  },
  proof: (_, book) => {
    if (book) commit({ dialog: { kind: 'proof', book, source: app().source } });
  },
  // Only the web app: a copy as an ordinary file, and room for other books.
  export: async (format, book) => {
    if (isPublic(book)) trackArchiveAction('file_action', { action: 'export', kind: kindAs(book) });
    if (isPublic(book) && !(await browser().exportItem(book.item, format as Format))) failure();
  },
  'ask-remove': (_, book) => {
    if (book) commit({ dialog: { kind: 'remove', book } });
  },
  remove: async (item) => {
    commit({ dialog: null });
    if (!(await browser().removeItem(item))) failure();
  },
  seed: (_, book) => {
    if (book) commit({ dialog: { kind: 'share', book } });
  },
  share: async (id) => {
    commit({ dialog: null });
    trackArchiveAction('file_action', { action: 'seed' });
    await bridge.seed(id);
  },
  stop: async () => {
    await bridge.stop();
  },
  // The transfer that is running now.
  active: () => {
    const job = app().library?.job;
    if (!job) return;
    go(job.action === 'seed' ? 'saved' : 'browse', { selection: job.id });
    if (app().look.layout === 'list') showRecord(true);
    else choose(app().selection);
  },
  // Another book that a message mentions.
  about: (id) => {
    if (!app().library?.rows.some((b) => b.id === id)) return visit(id);
    go('browse', { selection: id });
    // The other layouts show the book next to the list.
    if (app().look.layout === 'list') showRecord(true);
    else choose(app().selection);
  },
  sort: (value) => sortBy(value as Sort),
  clear: () => {
    commitNow({ query: '', choices: noChoices, opened: false });
    search();
  },
  'search-all': () => go('browse', { query: app().query }),
  // The same search, for every kind of file.
  'all-kinds': () => {
    const { query, filter, choices } = app();
    go('browse', { query, filter, choices });
  },
  connect: () => commit({ settings: false, dialog: { kind: 'connection' } }),
  discover: () => go('sources', { discover: true }),
  // The reader's collections.
  'add-collection': (address) => commit({ dialog: { kind: 'add-collection', address } }),
  'share-collection': (key) => {
    const { library } = app();
    const list = library ? indexerFor(library, key) : undefined;
    if (isList(list)) commit({ dialog: { kind: 'share-collection', list } });
  },
  'open-collection': async (key) => {
    commit({ dialog: null });
    const { route } = app();
    // One that was only just added has no books yet for a moment.
    await until(
      (state) =>
        state.route !== route ||
        state.dialog !== null ||
        state.library?.lists.find((l) => l.key === key)?.status !== 'loading' ||
        !!indexerFor(state.library, key)?.available,
    );
    if (app().route === route && !app().dialog) actions.filter(key);
  },
  'report-listing': (_, book) => {
    if (isPublic(book)) commit({ dialog: { kind: 'report-listing', book } });
  },
  'open-source-url': async (url) => {
    if (!url.startsWith('https://')) return;
    if (bridge.desktop) await bridge.desktop.openUrl(url);
    else window.open(url, '_blank', 'noopener,noreferrer');
  },
  'add-list': async (key) => {
    if (await bridge.add(key)) trackArchiveAction('source_added', { origin: 'suggested' });
  },
  'ask-drop': (key) => {
    const { library } = app();
    const list = library ? indexerFor(library, key) : undefined;
    if (isList(list)) commit({ dialog: { kind: 'drop', list } });
  },
  'drop-list': async (key) => {
    commit({ dialog: null });
    await bridge.drop(key);
  },
  'move-up': (key) => moveList(key, -1),
  'move-down': (key) => moveList(key, 1),
  'check-lists': async () => {
    await bridge.check();
  },
  connections: () => commit({ settings: false, dialog: { kind: 'connections' } }),
  trial: async () => {
    commit({ dialog: null });
    if (await mac().trial()) go('browse');
  },
  refresh: async () => {
    if (app().library?.connected) await mac().refresh();
    else commit({ dialog: { kind: 'connection' } });
  },
  keep: (id) => {
    commit({ settings: false });
    go('keep');
    $('keep-' + id)?.scrollIntoView({ block: 'center' });
  },
  guide: async () => {
    if (!(await mac().openGuide())) failure();
  },
  // Somebody's profile, or the reader's own.
  person: (person) => {
    commit({ settings: false, dialog: null });
    go('profile', { person: person === app().library?.me?.key ? '' : person });
  },
  topics: () => {
    commit({ settings: false, dialog: null });
    go('forum', { forum: { tab: 'sections' } });
  },
  'forum-section': (code) => openForum(code ? { tab: 'sections', section: code } : { tab: 'sections' }),
  pass: () => openForum({ tab: 'pass' }),
  'forum-community': (address) => openForum(address ? { tab: 'communities', community: address } : { tab: 'communities' }),
  'forum-thread': (target) => {
    const sep = target.indexOf('/');
    if (sep < 1) return;
    openForum({ tab: 'communities', community: target.slice(0, sep), thread: target.slice(sep + 1) });
  },
  // Reading and writing about books.
  'add-community': () => commit({ dialog: { kind: 'add-community' } }),
  join: async (key) => {
    await bridge.join(key);
  },
  leave: async (key) => {
    await bridge.leave(key);
  },
  'ask-take-back': (cid) => commit({ dialog: { kind: 'take-back', cid } }),
  account: (step) => commit({ dialog: { kind: 'me', ...(step && { step: step as AccountStep }) } }),
  'ask-log-out': () => commit({ dialog: { kind: 'log-out' } }),
  'ask-forget': () => commit({ dialog: { kind: 'forget' } }),
  forget: async () => {
    commit({ dialog: null });
    if (!(await bridge.me.remove())) failure();
  },
  'own-node': () => commit({ dialog: { kind: 'own-node' } }),
  'ask-delete-profile': () => commit({ dialog: { kind: 'delete-profile' } }),
  close: closeDialog,
  settings: () => commit({ settings: true }),
  'close-settings': () => commit({ settings: false }),
  'load-rest': () => {
    trackArchiveAction('catalogue_load_rest');
    browser().loadRest();
  },
} satisfies Record<string, (value: string, book: Book | undefined) => void | Promise<void>>;
export type Action = keyof typeof actions;

export async function run(action: Action, value = ''): Promise<void> {
  // In the list, a row's own buttons choose the row first.
  if (['open', 'get', 'read'].includes(action) && value) commitNow({ selection: value, ...(value === app().selection ? {} : { source: '' }) });
  const { shown, selection } = app();
  await actions[action](
    value,
    shown?.books.find((b) => b.id === selection),
  );
}

// Up and down move by a whole row of covers. Covers of different kinds don't line up, so the nearest one is next.
function besideRow(step: number): string | undefined {
  const tiles = [...document.querySelectorAll<HTMLButtonElement>('#results .tiles .tile')].map((tile) => ({ id: tile.dataset.value, at: tile.getBoundingClientRect() }));
  const now = tiles.find((t) => t.id === app().selection)?.at;
  if (!now) return undefined;
  const row = tiles.reduce<typeof tiles>((nearest, t) => {
    const by = step > 0 ? t.at.top - now.top : now.top - t.at.top;
    if (by < 1) return nearest;
    const best = nearest.length ? Math.abs(nearest[0].at.top - now.top) : Infinity;
    return by > best + 1 ? nearest : by < best - 1 ? [t] : [...nearest, t];
  }, []);
  const middle = ({ left, width }: DOMRect) => left + width / 2;
  return row.toSorted((a, b) => Math.abs(middle(a.at) - middle(now)) - Math.abs(middle(b.at) - middle(now)))[0]?.id;
}
function onKey(event: KeyboardEvent): void {
  const { dialog, settings, reading, finding, opened, query, shown, mac: onMac } = app();
  if (dialog || settings) return;
  const { target } = event;
  if (!(target instanceof HTMLElement)) return;
  // While somebody writes, the arrows and Escape belong to their text.
  if (target.tagName === 'TEXTAREA') return;
  if (event.key === 'Escape') {
    if (reading) (finding ? hideFind : closeReader)();
    else if (opened) showRecord(false);
    else if (query) void run('clear');
    return;
  }
  if ((event.metaKey || (!onMac && event.ctrlKey)) && event.key === 'k') {
    event.preventDefault();
    search();
    return;
  }
  if (reading || !shown || target.tagName === 'SELECT') return;
  const ids = shown.route === 'browse' || shown.route === 'saved' ? shown.books.map((b) => b.id) : [];
  const typing = target.id === 'query';
  const steps: Record<string, number> = { ArrowDown: 1, ArrowUp: -1, ...(typing ? {} : { ArrowRight: 1, ArrowLeft: -1 }) };
  const step = steps[event.key];
  if (step && ids.length && !event.metaKey && !event.altKey) {
    event.preventDefault();
    const byRow = /Up|Down/.test(event.key) && !typing && !!document.querySelector('#results .tiles .tile');
    const next = byRow ? besideRow(step) : ids[ids.indexOf(app().selection) + step];
    if (next) choose(next, !!$('results')?.contains(target));
  }
  if (event.key === 'Enter' && typing) $('results')?.querySelector<HTMLElement>('[aria-pressed=true]')?.focus();
}

export function listen(): void {
  document.addEventListener('keydown', onKey);
  if (!app().mac) {
    window.addEventListener('popstate', () => {
      const { route, kind, forum, person, discover } = placeAt(location.hash);
      go(route, { kind, person, discover, ...(forum && { forum }) });
    });
    // A link to a source opens the dialog. Nobody is contacted before the reader agrees.
    const address = communityAt(location.hash);
    if (address) commit({ dialog: { kind: 'add-collection', address } });
  }
  bridge.desktop?.onSearch(search);
  bridge.desktop?.onSettings(() => {
    if (!app().dialog) commit({ settings: true });
  });
}
