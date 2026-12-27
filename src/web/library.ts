// The web app's side of the bridge. It searches the built-in catalogue inside
// the browser, so nobody else learns what is searched for. Downloads, reading
// and Bitsocial connections need the Mac app for now.
import { facetNames } from '../../catalogue/store.ts';
import type { FacetName } from '../../catalogue/store.ts';
import { Questions } from '../../catalogue/thread.ts';
import type { Answer, Progress } from '../../catalogue/thread.ts';
import type { Manifest } from '../../catalogue/format.ts';
import type { Bridge, CatalogueInfo, Facets, View } from '../bridge.ts';
import { toPublicBook } from '../lib/public-book.ts';

export type FromWorker = Answer | Progress | { event: 'opened'; manifest: Manifest } | { event: 'missing' } | { event: 'failed' };

const viewOf = (catalogue: CatalogueInfo | null): View => ({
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
  saved: [],
  damaged: 0,
  job: null,
  problem: '',
});

export function openLibrary(): Bridge {
  const worker = new Worker(new URL('worker.ts', import.meta.url), { type: 'module' });
  const questions = new Questions((question) => worker.postMessage(question));
  let catalogue: CatalogueInfo | null = null;
  let listener: (view: View) => void = () => {};
  const opened = Promise.withResolvers<View>();
  const change = (next: Partial<CatalogueInfo>) => {
    if (!catalogue) return;
    catalogue = { ...catalogue, ...next };
    listener(viewOf(catalogue));
  };
  const fail = () => {
    questions.stop();
    change({ failed: true, rest: undefined });
    opened.resolve(viewOf(catalogue));
  };
  worker.addEventListener('error', fail);
  worker.addEventListener('message', ({ data }: MessageEvent<FromWorker>) => {
    if (!('event' in data)) questions.receive(data);
    else if (data.event === 'progress') change({ ready: data.ready, complete: data.complete, rest: data.rest });
    else if (data.event === 'opened') {
      const { name, created, count, rights } = data.manifest;
      catalogue = { name, created, count, rights, ready: 0, complete: false, failed: false };
      opened.resolve(viewOf(catalogue));
    } else fail();
  });
  // Relative to the page, so the site also works from a folder.
  worker.postMessage({ open: new URL('catalogue/', document.baseURI).href });

  return {
    view: () => opened.promise,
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
    loadRest: () => {
      change({ rest: undefined });
      worker.postMessage('rest');
    },
  };
}
