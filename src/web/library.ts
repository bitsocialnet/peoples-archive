// The web app's side of the bridge. It searches the reader's lists inside the
// browser, so nobody else learns what is searched for. It also gets, keeps and
// shares books, and reads the communities where other people post their lists.
import { bookOnly, readManifest } from '../../catalogue/format.ts';
import type { Book } from '../../catalogue/format.ts';
import { facetNames } from '../../catalogue/store.ts';
import type { FacetName } from '../../catalogue/store.ts';
import { Questions } from '../../catalogue/thread.ts';
import type { Answer, FromSearch } from '../../catalogue/thread.ts';
import { Covers } from '../../indexers/covers.ts';
import { Lists } from '../../indexers/lists.ts';
import type { NetworkThread } from '../../indexers/lists.ts';
import type { Reading } from '../../indexers/network.ts';
import type { Bridge, Facets, Job, View } from '../bridge.ts';
import { defaults } from '../lib/network.ts';
import type { Connections } from '../lib/network.ts';
import { PUBLIC, toPublicBook } from '../lib/public-book.ts';
import { contents, entries, forget, keep, keepSetting, parts, pictures, setting } from './saved.ts';
import type { Entry } from './saved.ts';
import { download, share } from './transfer.ts';
import type { Contents, Report } from './transfer.ts';

const reasons = ['timeout', 'integrity', 'changed', 'gone', 'network', 'format', 'size', 'disk', 'browser'];
const itemOf = (id: string) => id.slice(PUBLIC.length);

function openNetwork(settings: Connections): NetworkThread {
  const worker = new Worker(new URL('bitsocial.ts', import.meta.url), { type: 'module' });
  const questions = new Questions<Reading>((question) => worker.postMessage(question));
  worker.addEventListener('message', ({ data }: MessageEvent<Answer>) => questions.receive(data));
  worker.addEventListener('error', () => questions.stop());
  worker.postMessage({ open: settings });
  return {
    ask: (method, ...args) => questions.ask(method, ...args),
    close: () => {
      questions.stop();
      worker.terminate();
    },
  };
}
// Relative to the page, so the site also works from a folder.
const catalogue = new URL('catalogue/', document.baseURI).href;
async function builtIn(): Promise<{ manifest: string; base: string } | undefined> {
  try {
    const response = await fetch(catalogue + 'manifest.json');
    if (!response.ok) return undefined;
    const manifest = await response.text();
    readManifest(manifest);
    return { manifest, base: catalogue };
  } catch {
    return undefined;
  }
}

export async function openLibrary(): Promise<Bridge> {
  const { VITE_TRACKERS: named } = import.meta.env;
  const [included, all, saveds, connections] = await Promise.all([builtIn(), entries(), setting('lists'), setting('connections')]);
  const saved = new Map<string, Entry>(all.map((entry) => [entry.book.id, entry]));
  let job: Job | null = null;
  let transfer: AbortController | null = null;
  let listener: (view: View) => void = () => {};
  const worker = new Worker(new URL('worker.ts', import.meta.url), { type: 'module' });
  const update = () => listener(view());
  const lists = new Lists({
    builtIn: included,
    search: (message) => worker.postMessage(message),
    openNetwork,
    ...(named !== undefined && { standard: { ...defaults, trackers: named.split(' ').filter(Boolean) } }),
    save: keepSetting,
    kept: parts,
    read: async (base, name) => {
      const response = await fetch(base + name);
      if (!response.ok) throw Error('network');
      return new Uint8Array(await response.arrayBuffer());
    },
    changed: update,
  });
  const covers = new Covers({ ...pictures, packed: (list, n) => lists.cover(list, n), fetch: (url, init) => fetch(url, init) });
  const { questions } = lists;
  const view = (): View => ({
    trial: 'hidden',
    status: 'offline',
    title: '',
    connected: false,
    directory: '',
    limited: false,
    rejected: 0,
    indexes: [],
    rows: [],
    ...lists.view(),
    talk: [],
    saved: [...saved.values()].map(({ book, file, lists: listedIn }) => ({ ...toPublicBook(book), lists: listedIn, files: { text: file }, canSeed: true })),
    damaged: 0,
    job: job && { ...job },
    problem: '',
  });
  worker.addEventListener('error', () => lists.stopped(false));
  worker.addEventListener('message', ({ data }: MessageEvent<FromSearch>) => lists.receive(data));
  lists.start({ lists: saveds, connections });

  // One transfer at a time, as in the Mac app.
  const run = (details: Omit<Job, 'phase'>, task: (report: Report, signal: AbortSignal) => Promise<Partial<Job>>): boolean => {
    if (transfer) return false;
    const abort = new AbortController();
    const now: Job = { ...details, phase: 'starting' };
    const report: Report = ({ event, bytes, done, total, readers, uploaded }) => {
      if (abort.signal.aborted) return;
      if (event === 'seeding') now.phase = 'seeding';
      else if (event === 'connecting') now.phase = 'connecting';
      else if (event === 'found') Object.assign(now, { phase: 'receiving', bytes, done: 0, total: bytes, readers: 0 });
      else if (event === 'progress') Object.assign(now, { done, total, readers });
      else if (event === 'sharing') Object.assign(now, { uploaded, readers });
      update();
    };
    transfer = abort;
    job = now;
    task(report, abort.signal)
      .then((stats) => Object.assign(now, { ...stats, phase: 'complete' }))
      .catch((error: unknown) => {
        now.phase = abort.signal.aborted ? 'cancelled' : 'failed';
        now.reason = error instanceof Error && reasons.includes(error.message) ? error.message : 'worker';
      })
      .finally(() => {
        transfer = null;
        update();
      });
    update();
    return true;
  };
  // The saved text, checked again on each use.
  const open = async (item: string): Promise<{ entry: Entry; data: Contents } | undefined> => {
    const entry = saved.get(item);
    const data = entry && (await contents(item).catch(() => undefined));
    if (!entry || !data) return undefined;
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data.text));
    return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('') === entry.file.sha256 ? { entry, data } : undefined;
  };

  return {
    view: () => Promise.resolve(view()),
    look: (address) => lists.look(address),
    add: lists.add,
    drop: lists.drop,
    turn: lists.turn,
    move: lists.move,
    check: lists.check,
    connections: lists.connections,
    setConnections: lists.setConnections,
    search: async (query) => {
      const { rows, total } = await questions.ask('search', query);
      return { total, rows: rows.map(toPublicBook) };
    },
    cover: (item, at, archive) => covers.get(item, at, archive),
    facets: async (query) => {
      const groups = await Promise.all(facetNames.map(async (name): Promise<[FacetName, Facets[FacetName]]> => [name, await questions.ask('facet', name, query)]));
      return { ...(Object.fromEntries(groups) as Record<FacetName, Facets[FacetName]>), list: await questions.ask('counts', query) };
    },
    onChange: (fn) => {
      listener = fn;
    },
    fetch: async (id, at, kind) => {
      const found = at && kind === 'text' ? await questions.ask('get', at.list, at.n) : undefined;
      if (found?.id !== itemOf(id) || saved.has(found.id)) return false;
      const book: Book = bookOnly(found);
      return run({ id, action: 'download', kind, public: true }, async (report, signal) => {
        const { file, contents: data } = await download(book, lists.connected.trackers, report, signal);
        signal.throwIfAborted();
        const entry = { book, file, lists: found.lists };
        await keep(entry, data).catch(() => {
          throw Error('disk');
        });
        saved.set(book.id, entry);
        // Ask the browser not to clear books when space runs low.
        void navigator.storage?.persist?.().catch(() => false);
        return { bytes: file.bytes, archive: file.archive, readers: file.readers };
      });
    },
    readItem: async (item) => {
      const copy = await open(item);
      return copy ? new TextDecoder().decode(copy.data.text) : false;
    },
    seed: async (id) => {
      const item = itemOf(id);
      if (!saved.has(item)) return false;
      return run({ id, action: 'seed', public: true }, async (report, signal) => {
        const copy = await open(item);
        if (!copy) throw Error('integrity');
        const { entry, data } = copy;
        return share(entry.book, data, lists.connected.trackers, report, signal);
      });
    },
    stop: async () => {
      if (!transfer || !job) return false;
      job.phase = 'stopping';
      transfer.abort();
      update();
      return true;
    },
    browser: {
      exportItem: async (item) => {
        const copy = await open(item);
        if (!copy) return false;
        const { title, year } = copy.entry.book;
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob([copy.data.text], { type: 'text/plain;charset=utf-8' }));
        link.download = `${title
          .replace(/[^\p{L}\p{N}\p{M} ,.'’()-]+/gu, ' ')
          .trim()
          .slice(0, 90)} (${year}).txt`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
        return true;
      },
      removeItem: async (item) => {
        if (transfer && job?.id === PUBLIC + item) return false;
        const removed = await forget(item).then(
          () => true,
          () => false,
        );
        if (removed) saved.delete(item);
        if (job?.id === PUBLIC + item) job = null;
        update();
        return removed;
      },
      loadRest: () => worker.postMessage({ again: 'rest' }),
    },
  };
}
