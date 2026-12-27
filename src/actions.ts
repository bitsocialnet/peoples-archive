// What the buttons and keys do.
import { flushSync } from 'react-dom';
import type { Desktop } from './bridge.ts';
import { indexerFor, isPublic, noChoices, savedCopy } from './lib/library.ts';
import type { Book, Route, Sort } from './lib/library.ts';
import { app, bridge, commit } from './store.ts';
import type { App } from './store.ts';

const $ = (id: string) => document.getElementById(id);
// For steps that then move the focus or scroll in the changed page.
const commitNow = (patch: Partial<App>): void => flushSync(() => commit(patch));
const mac = (): Desktop => {
  if (!bridge.desktop) throw Error('Only the Mac app can do this');
  return bridge.desktop;
};

// The same width as in style.css.
const isPhone = () => !app().mac && window.matchMedia('(max-width: 760px)').matches;

export function toTop(): void {
  for (const id of ['results', 'detail', 'view']) $(id)?.scrollTo(0, 0);
}
export function go(route: Route, filter = '', selection = ''): void {
  toTop();
  commitNow({ route, filter, selection, source: '', choices: noChoices, opened: false, query: '' });
}
export function search(): void {
  const { dialog, settings, reading } = app();
  if (dialog || settings) return;
  if (reading) commitNow({ finding: true });
  const field = $(reading ? 'find' : 'query');
  if (!(field instanceof HTMLInputElement)) return;
  field.focus();
  field.select();
}
export function choose(id: string, focus = false): void {
  commitNow({ selection: id, ...(id === app().selection ? {} : { source: '' }) });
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

async function read(book: Book) {
  const text = await (isPublic(book) ? mac().readItem(book.item) : mac().read(book.id));
  if (!text) return failure();
  const { library } = app();
  const copy = library ? savedCopy(library, book.id) : undefined;
  const digest = isPublic(copy) ? copy.files?.text?.sha256 : copy?.sha256;
  commitNow({ reading: { book, text, digest: digest ?? book.id }, finding: false });
}

const fetchBook = (book: Book, kind = app().format) => (isPublic(book) ? mac().fetch(book.id, book.n, kind) : mac().download(book.id, app().source));
const actions = {
  route: (value) => go(value as Route),
  browse: () => go('browse'),
  filter: (key) => {
    const { library } = app();
    if (library && indexerFor(library, key)?.available) go('browse', key);
    else go('indexes', '', key);
  },
  select: (id) => {
    choose(id);
    // A phone has no room for the details next to the results, so they open as a page.
    if (isPhone() && app().route !== 'indexes') showRecord(true);
  },
  open: () => showRecord(true),
  shut: () => showRecord(false),
  get: async (_, book) => {
    showRecord(true);
    if (book) await fetchBook(book);
  },
  fetch: async (kind, book) => {
    if (book) await fetchBook(book, kind === 'text' ? 'text' : 'pdf');
  },
  download: async (_, book) => {
    if (book) await fetchBook(book);
  },
  'open-pdf': async (_, book) => {
    if (isPublic(book) && !(await mac().openItem(book.item))) failure();
  },
  read: async (_, book) => {
    if (book) await read(book);
  },
  reveal: async (_, book) => {
    if (!book) return;
    if (!(await (isPublic(book) ? mac().revealItem(book.item, book.files?.pdf ? 'pdf' : 'text') : mac().reveal(book.id)))) failure();
  },
  proof: (_, book) => {
    if (book) commit({ dialog: { kind: 'proof', book, source: app().source } });
  },
  seed: (_, book) => {
    if (book) commit({ dialog: { kind: 'share', book } });
  },
  share: async (id) => {
    commit({ dialog: null });
    await mac().seed(id);
  },
  stop: async () => {
    await mac().stop();
  },
  // The transfer that is running now.
  active: () => {
    const job = app().library?.job;
    if (!job) return;
    go(job.action === 'seed' ? 'saved' : 'browse', '', job.id);
    if (app().look.layout === 'list') showRecord(true);
    else choose(app().selection);
  },
  // Another edition that a message mentions.
  edition: (pg) => {
    const book = app().library?.rows.find((b) => b.pg === Number(pg));
    if (!book) return;
    go('browse', '', book.id);
    choose(app().selection);
  },
  sort: (value) => sortBy(value as Sort),
  clear: () => {
    commitNow({ query: '', choices: noChoices, opened: false });
    search();
  },
  connect: () => commit({ dialog: { kind: 'connection' } }),
  trial: async () => {
    commit({ dialog: null });
    if (await mac().trial()) go('browse');
  },
  refresh: async () => {
    if (app().library?.connected) await mac().refresh();
    else commit({ dialog: { kind: 'connection' } });
  },
  close: () => commit({ dialog: null }),
  settings: () => commit({ settings: true }),
  'close-settings': () => commit({ settings: false }),
  'load-rest': () => bridge.loadRest?.(),
} satisfies Record<string, (value: string, book: Book | undefined) => void | Promise<void>>;
export type Action = keyof typeof actions;

export async function run(action: Action, value = ''): Promise<void> {
  // In the list, a row's own buttons choose the row first.
  if (['open', 'get', 'read', 'open-pdf'].includes(action) && value) commitNow({ selection: value, ...(value === app().selection ? {} : { source: '' }) });
  const { shown, selection } = app();
  await actions[action](
    value,
    shown?.books.find((b) => b.id === selection),
  );
}

function onKey(event: KeyboardEvent): void {
  const { dialog, settings, reading, finding, opened, query, shown, mac: onMac } = app();
  if (dialog || settings) return;
  const { target } = event;
  if (!(target instanceof HTMLElement)) return;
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
  const ids = shown.route === 'indexes' ? shown.indexers.map((i) => i.key) : shown.books.map((b) => b.id);
  const typing = target.id === 'query';
  const steps: Record<string, number> = { ArrowDown: 1, ArrowUp: -1, ...(typing ? {} : { ArrowRight: 1, ArrowLeft: -1 }) };
  const step = steps[event.key];
  if (step && ids.length && !event.metaKey && !event.altKey) {
    event.preventDefault();
    // In a grid of covers, up and down move by a whole row.
    const tiles = [...document.querySelectorAll<HTMLElement>('#results .tiles .tile')];
    const across = tiles.filter((t) => t.offsetTop === tiles[0].offsetTop).length || 1;
    const next = ids[ids.indexOf(app().selection) + step * (/Up|Down/.test(event.key) && !typing ? across : 1)];
    if (next) choose(next, !!$('results')?.contains(target));
  }
  if (event.key === 'Enter' && typing) $('results')?.querySelector<HTMLElement>('[aria-pressed=true]')?.focus();
}

export function listen(): void {
  document.addEventListener('keydown', onKey);
  bridge.desktop?.onSearch(search);
  bridge.desktop?.onSettings(() => {
    if (!app().dialog) commit({ settings: true });
  });
}
