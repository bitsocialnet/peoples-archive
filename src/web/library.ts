// The web app's side of the bridge. It searches the built-in catalogue inside
// the browser, so nobody else learns what is searched for. It also gets, keeps
// and shares the plain text of books. Bitsocial connections need the Mac app for now.
import { validBook } from '../../catalogue/format.ts';
import type { Book, Manifest } from '../../catalogue/format.ts';
import { facetNames } from '../../catalogue/store.ts';
import type { FacetName } from '../../catalogue/store.ts';
import { Questions } from '../../catalogue/thread.ts';
import type { Answer, Progress } from '../../catalogue/thread.ts';
import type { Bridge, CatalogueInfo, Facets, Job, View } from '../bridge.ts';
import { PUBLIC, toPublicBook } from '../lib/public-book.ts';
import { contents, entries, forget, keep } from './saved.ts';
import type { Entry } from './saved.ts';
import { download, share } from './transfer.ts';
import type { Contents, Report } from './transfer.ts';

export type FromWorker = Answer | Progress | { event: 'opened'; manifest: Manifest } | { event: 'missing' } | { event: 'failed' };

const reasons = ['timeout', 'integrity', 'changed', 'gone', 'network', 'format', 'size', 'disk', 'browser'];
const itemOf = (id: string) => id.slice(PUBLIC.length);

export function openLibrary(): Bridge {
  const worker = new Worker(new URL('worker.ts', import.meta.url), { type: 'module' });
  const questions = new Questions((question) => worker.postMessage(question));
  let catalogue: CatalogueInfo | null = null;
  let saved = new Map<string, Entry>();
  let job: Job | null = null;
  let transfer: AbortController | null = null;
  let listener: (view: View) => void = () => {};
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
    catalogue,
    talk: [],
    saved: [...saved.values()].map(({ book, file }) => ({ ...toPublicBook(book), files: { text: file }, canSeed: true })),
    damaged: 0,
    job: job && { ...job },
    problem: '',
  });
  const update = () => listener(view());

  const opened = Promise.withResolvers<void>();
  const change = (next: Partial<CatalogueInfo>) => {
    if (!catalogue) return;
    catalogue = { ...catalogue, ...next };
    update();
  };
  const fail = () => {
    questions.stop();
    change({ failed: true, rest: undefined });
    opened.resolve();
  };
  worker.addEventListener('error', fail);
  worker.addEventListener('message', ({ data }: MessageEvent<FromWorker>) => {
    if (!('event' in data)) questions.receive(data);
    else if (data.event === 'progress') change({ ready: data.ready, complete: data.complete, rest: data.rest });
    else if (data.event === 'opened') {
      const { name, created, count, rights } = data.manifest;
      catalogue = { name, created, count, rights, ready: 0, complete: false, failed: false };
      opened.resolve();
    } else fail();
  });
  // Relative to the page, so the site also works from a folder.
  worker.postMessage({ open: new URL('catalogue/', document.baseURI).href });
  const shelf = entries().then((all) => {
    saved = new Map(all.map((entry) => [entry.book.id, entry]));
  });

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
    view: async () => {
      await Promise.all([opened.promise, shelf]);
      return view();
    },
    search: async (query) => {
      const { rows, total } = await questions.ask('search', query);
      return { total, rows: rows.map(toPublicBook) };
    },
    facets: async (query) => {
      const groups = await Promise.all(facetNames.map(async (name): Promise<[FacetName, Facets[FacetName]]> => [name, await questions.ask('facet', name, query)]));
      return Object.fromEntries(groups) as Facets;
    },
    onChange: (fn) => {
      listener = fn;
    },
    fetch: async (id, n, kind) => {
      const found: unknown = n === undefined || kind !== 'text' ? undefined : await questions.ask('get', n);
      if (!found || !validBook(found as Book) || (found as Book).id !== itemOf(id) || saved.has(itemOf(id))) return false;
      const { id: item, title, author, volume, year, language, btih } = found as Book;
      const book: Book = { id: item, title, author, volume, year, language, btih };
      return run({ id, action: 'download', kind, public: true }, async (report, signal) => {
        const { file, contents: data } = await download(book, report, signal);
        signal.throwIfAborted();
        const entry = { book, file };
        await keep(entry, data).catch(() => {
          throw Error('disk');
        });
        saved.set(item, entry);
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
        return share(entry.book, data, report, signal);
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
      loadRest: () => {
        change({ rest: undefined });
        worker.postMessage('rest');
      },
    },
  };
}
