// The web app's side of the bridge. It searches the reader's lists inside the
// browser, so nobody else learns what is searched for. It also gets, keeps and
// shares books, and talks to the communities where people post lists and messages.
import { BUILT_IN, bookOnly, endingOf, endings, isDirectBook, toHex } from '../../catalogue/format.ts';
import type { Format } from '../../catalogue/format.ts';
import { Questions } from '../../catalogue/thread.ts';
import type { Answer, FromSearch } from '../../catalogue/thread.ts';
import { DirectoryRegistry } from '../../directories/registry.ts';
import { checkCuratorPassBalance } from '../../directories/voting.ts';
import { Lists } from '../../indexers/lists.ts';
import type { Kept, NetworkThread } from '../../indexers/lists.ts';
import type { Asking } from '../../indexers/network.ts';
import type { Bridge, Job, Place, View } from '../bridge.ts';
import { mediaTypes, FileLists, WEB_LIMIT, sizesIn, textOf } from '../lib/formats.ts';
import { defaults } from '../lib/network.ts';
import type { Connections } from '../lib/network.ts';
import { PUBLIC, toPublicBook } from '../lib/public-book.ts';
import { openMe } from '../../talk/me.ts';
import { readTorrent } from '../lib/torrent.ts';
import { zip } from '../lib/zip.ts';
import { cached } from './cached.ts';
import { contents, entries, forget, keep, parts, setting } from './saved.ts';
import type { Entry } from './saved.ts';
import { extras, included, isKept, keepApp, packSite, remember } from './site.ts';
import { booksChanged, changeMe, openTabs, saveSetting } from './tabs.ts';
import { askAround, download, share } from './transfer.ts';
import type { Contents, Report } from './transfer.ts';

const reasons = ['timeout', 'integrity', 'changed', 'gone', 'network', 'format', 'size', 'disk', 'browser'];
const types: Partial<Record<Format, string>> = { ...mediaTypes, text: 'text/plain;charset=utf-8', pdf: 'application/pdf', epub: 'application/epub+zip' };
const itemOf = (id: string) => id.slice(PUBLIC.length);

function saveAs(data: Blob, name: string): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(data);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}
function openNetwork(settings: Connections): NetworkThread {
  const worker = new Worker(new URL('bitsocial.ts', import.meta.url), { type: 'module' });
  const questions = new Questions<Asking>((question) => worker.postMessage(question));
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
export async function openLibrary(): Promise<Bridge> {
  const { VITE_TRACKERS: named, VITE_ACCOUNT_SERVICE: standard } = import.meta.env;
  const names = ['lists', 'connections', 'talk', 'news', 'me', 'directories'] as const;
  const [builtIn, others, all, [saveds, connections, talk, news, saidMe, savedDirs]] = await Promise.all([
    included(),
    extras(),
    entries(),
    Promise.all(names.map(setting)),
  ]);
  const saved = new Map<string, Entry>();
  const show = (books: Entry[]) => {
    saved.clear();
    for (const entry of books) saved.set(entry.book.id, entry);
  };
  show(all ?? []);
  let job: Job | null = null;
  let transfer: AbortController | null = null;
  let listener: (view: View) => void = () => {};
  const worker = new Worker(new URL('worker.ts', import.meta.url), { type: 'module' });
  const update = () => listener(view());
  const me = openMe({
    saved: saidMe,
    change: changeMe,
    changed: () => update(),
    saveAs: (text, name) => {
      saveAs(new Blob([text], { type: 'text/plain' }), name);
      return true;
    },
    standard,
    node: () => lists.connected.node,
    away: (...errand) => lists.away(...errand),
    say: (key, text) => lists.talk.note(key, text),
    takeBack: (key, cid) => lists.talk.eraseNote(key, cid),
  });
  const lists = new Lists({
    builtIn,
    extras: others,
    search: (message) => worker.postMessage(message),
    openNetwork,
    ...(named !== undefined && { standard: { ...defaults, trackers: named.split(' ').filter(Boolean) } }),
    save: saveSetting,
    me: me.writer,
    kept: parts,
    read: async (base, pack) => new Uint8Array(await cached(base + pack.sha256 + '.covers', pack)),
    readPart: async (base, part) => new Uint8Array(await cached(base + part.sha256 + '.part', part)),
    askAround: (btih) => askAround(btih, lists.connected.trackers),
    changed: update,
  });
  const directories = new DirectoryRegistry({
    save: () => saveSetting('directories'),
    sync: {
      follow: (address) => lists.followCommunity(address),
      unfollow: (address) => lists.unfollowCommunity(address),
      drop: (key) => lists.drop(key),
    },
    changed: update,
  });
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
    ...me.view(),
    saved: [...saved.values()].map(({ book, files, lists: listedIn }) => ({ ...toPublicBook(book), lists: listedIn, files, canSeed: !isDirectBook(book) })),
    damaged: 0,
    job: job && { ...job },
    problem: '',
    people: null,
    directories: directories.view(),
  });
  worker.addEventListener('error', () => lists.stopped(false));
  const comesWith = new Map([...(builtIn ? [[BUILT_IN, builtIn] as const] : []), ...others]);
  const remembered = new Set<string>();
  worker.addEventListener('message', ({ data }: MessageEvent<FromSearch>) => {
    lists.receive(data);
    if (!('event' in data) || data.event !== 'progress' || !data.ready || remembered.has(data.list)) return;
    remembered.add(data.list);
    void remember(data.list, comesWith);
  });
  lists.start({ lists: saveds, connections, talk, news });
  directories.load(savedDirs);
  const listState = (name: Kept) => ({
    text: () => lists.text(name),
    load: (text: string) => {
      lists.reload(name, text);
      update();
    },
  });
  openTabs(
    {
      lists: listState('lists'),
      connections: listState('connections'),
      talk: listState('talk'),
      news: listState('news'),
      directories: {
        text: () => directories.text,
        load: (text) => {
          directories.load(text);
          update();
        },
      },
    },
    me.load,
    async () => {
      const books = await entries();
      if (!books) return;
      show(books);
      // Another tab removed the book that this one is sharing.
      if (job?.action === 'seed' && !saved.has(itemOf(job.id))) stop();
      update();
    },
  );
  // The books come first.
  setTimeout(keepApp, 2000);

  const fileLists = new FileLists((url, init) => fetch(url, init));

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
  const stop = (): boolean => {
    if (!transfer || !job) return false;
    job.phase = 'stopping';
    transfer.abort();
    update();
    return true;
  };
  // A saved file, checked again on each use.
  const open = async (item: string, format: Format): Promise<{ entry: Entry; data: Contents } | undefined> => {
    const entry = saved.get(item);
    const data = entry?.files[format] && (await contents(item, format).catch(() => undefined));
    if (!entry || !data) return undefined;
    return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', data.data))) === entry.files[format]?.sha256 ? { entry, data } : undefined;
  };
  // The page names a row. The book itself always comes from the list, or from the saved copy.
  const described = async (item: string, at: Place | undefined): Promise<Entry | undefined> => {
    const known = saved.get(item);
    if (known || !at) return known;
    const found = await questions.ask('get', at.list, at.n);
    return found?.id === item ? { book: bookOnly(found), files: {}, lists: found.lists } : undefined;
  };
  const blob = (format: Format, { data }: Contents) => new Blob([data], { type: types[format] ?? 'application/octet-stream' });

  return {
    view: () => Promise.resolve(view()),
    look: (address) => lists.look(address),
    person: (address) => lists.person(address),
    add: lists.add,
    drop: lists.drop,
    hideNews: lists.hideNews,
    turn: lists.turn,
    move: lists.move,
    check: lists.check,
    connections: lists.connections,
    setConnections: lists.setConnections,
    mirrorList: async (key, overrides) => {
      try {
        const bundle = await lists.mirror(key, overrides);
        const safe =
          bundle.name
            .replace(/[^\p{L}\p{N} ._-]+/gu, ' ')
            .trim()
            .slice(0, 60) || 'catalogue-mirror';
        saveAs(zip(bundle.files), `${safe}-mirror.zip`);
        return { ok: true, count: bundle.count, missingParts: bundle.missingParts };
      } catch (error) {
        return { ok: false, reason: error instanceof Error ? error.message : 'worker' };
      }
    },
    continueList: (request) => lists.continueList({ ...request, pinIpfs: false }),
    reportListing: (request) => lists.reportListing(request),
    open: lists.open,
    addBooks: (request) => lists.addBooks(request),
    addDirectShard: (url, expectedSha256) => lists.addDirectShard(url, expectedSha256),
    directories: {
      refresh: async (force) => {
        await directories.refresh(force);
        return true;
      },
      addSource: async (input) => {
        const res = directories.addSource(input);
        if (res.ok) void directories.refresh(true);
        return res.ok ? { ok: true } : res;
      },
      toggleSource: (id, enabled) => Promise.resolve(directories.toggleSource(id, enabled)),
      removeSource: (id) => Promise.resolve(directories.removeSource(id)),
      followSlot: async (sourceId, code, mode) => {
        const slot = directories.view().slots.find((s) => s.sourceId === sourceId && s.code === code);
        if (!slot) return { added: 0, followed: [], reason: 'unknown' };
        const targets =
          slot.topThree.length > 0
            ? (mode === 'winner' ? (slot.winner ? [slot.winner] : []) : slot.topThree).map((c) => c.address)
            : slot.nominations.slice(0, mode === 'winner' ? 1 : 3).map((n) => n.name ?? n.publicKey);
        if (!targets.length) return { added: 0, followed: [], reason: 'empty' };
        let added = 0;
        let reachable = 0;
        const followed: string[] = [];
        for (const address of targets) {
          try {
            const res = await lists.followCommunity(address);
            reachable++;
            added += res.added;
            if (res.followed > 0) followed.push(address);
          } catch {}
        }
        if (followed.length) directories.recordSubscription(sourceId, code, followed);
        return { added, followed, ...(!followed.length && { reason: reachable ? 'none-added' : 'timeout' }) };
      },
      resolveWinner: (sourceId, code, choice) => directories.applyWinnerChoice(sourceId, code, choice),
      setAutoSwitch: (sourceId, code, enabled) => Promise.resolve(directories.setAutoSwitch(sourceId, code, enabled)),
      importSnapshot: async (sourceId, rawJson) => {
        const res = directories.importSnapshot(sourceId, rawJson);
        if (res.ok) await directories.reconcileAutoSwitches();
        return res.ok ? { ok: true } : res;
      },
      setPassConfig: (config) => Promise.resolve(directories.setPassConfig(config)),
      checkPass: async (wallet) => {
        const pass = directories.view().pass;
        if (!pass.contract) return { eligible: false, balance: 0, supportsErc5192: false, error: 'Curator Pass contract is not deployed yet.' };
        return checkCuratorPassBalance(pass.rpcUrl, pass.contract, wallet);
      },
      recordVote: (sourceId, code, bundle) => Promise.resolve(directories.recordVote(sourceId, code, bundle)),
      syncContest: async (sourceId, code) => {
        const criteria = directories.criteriaFor(sourceId, code);
        const pass = directories.view().pass;
        if (!criteria || !pass.contract) return { ok: false, reason: 'Configure a CPASS contract first.' };
        try {
          const res = await lists.voteSync(criteria, pass.rpcUrl);
          directories.applyLiveTally(sourceId, code, res.ranking, res.peers);
          return { ok: true, ...res };
        } catch (error) {
          return { ok: false, reason: error instanceof Error ? error.message : 'Could not sync live votes.' };
        }
      },
      prepareVote: async (sourceId, code, votes) => {
        const criteria = directories.criteriaFor(sourceId, code);
        const pass = directories.view().pass;
        if (!criteria || !pass.contract) return { ok: false, reason: 'Configure a CPASS contract first.' };
        try {
          const res = await lists.votePrepare(criteria, pass.rpcUrl, votes);
          return { ok: true, ...res };
        } catch (error) {
          return { ok: false, reason: error instanceof Error ? error.message : 'Could not prepare ballot.' };
        }
      },
      publishVote: async (sourceId, code, payload) => {
        const criteria = directories.criteriaFor(sourceId, code);
        const pass = directories.view().pass;
        if (!criteria || !pass.contract) return { ok: false, reason: 'Configure a CPASS contract first.' };
        try {
          const res = await lists.votePublish(criteria, pass.rpcUrl, payload);
          directories.applyLiveTally(sourceId, code, res.ranking);
          return { ok: true, ...res };
        } catch (error) {
          return { ok: false, reason: error instanceof Error ? error.message : 'Could not broadcast vote.' };
        }
      },
    },
    join: (community) => Promise.resolve(lists.talk.join(community)),
    leave: lists.leave,
    listen: lists.listen,
    discover: lists.discover,
    say: (draft) => lists.talk.say(draft),
    takeBack: (cid) => lists.talk.takeBack(cid),
    vote: (cid, on) => lists.vote(cid, on),
    answer: (answers) => lists.talk.answer(answers),
    giveUp: () => Promise.resolve(lists.talk.giveUp()),
    search: async (query) => {
      const { rows, total } = await questions.ask('search', query);
      return { total, rows: rows.map(toPublicBook) };
    },
    cover: (list, n) => lists.cover(list, n),
    find: lists.find,
    facets: (query, only) => lists.facets(query, only),
    onChange: (fn) => {
      listener = fn;
    },
    sizes: async (id, at) => {
      const { book, files = {} } = (await described(itemOf(id), at)) ?? {};
      if (!book || book.files) return false;
      // A saved book brought its torrent along. The smallest file is the quickest to load.
      const [kept] = book.formats.filter((f) => files[f]).sort((a, b) => (files[a]?.bytes ?? 0) - (files[b]?.bytes ?? 0));
      const copy = kept && (await contents(book.id, kept));
      return sizesIn(await (copy ? readTorrent(copy.torrent, book) : fileLists.get(book)), book, book.formats);
    },
    fetch: async (id, at, format) => {
      const entry = await described(itemOf(id), at);
      if (!entry || entry.files[format]) return false;
      const { book } = entry;
      return run({ id, action: 'download', format, public: true }, async (report, signal) => {
        let file: { path: string; bytes: number; sha256: string; archive: number; readers: number };
        let data: Contents;
        if (isDirectBook(book)) {
          const listed = book.files?.find((f) => f.format === format);
          if (!listed?.url) throw Error('format');
          report({ event: 'connecting' });
          const reply = await fetch(listed.url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' }).catch(() => {
            throw Error('network');
          });
          if (!reply.ok || !reply.body) throw Error(reply.status === 404 || reply.status === 403 ? 'gone' : 'network');
          const expected = Number(reply.headers.get('content-length')) || listed.bytes || 0;
          if (expected > WEB_LIMIT) throw Error('size');
          if (expected) report({ event: 'found', bytes: expected });
          const chunks: Uint8Array[] = [];
          let total = 0;
          const reader = reply.body.getReader();
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            total += value.length;
            if (total > WEB_LIMIT) throw Error('size');
            chunks.push(value);
            report({ event: 'progress', done: total, total: Math.max(expected, total), readers: 0 });
          }
          const combined = new Uint8Array(total);
          let offset = 0;
          for (const chunk of chunks) {
            combined.set(chunk, offset);
            offset += chunk.length;
          }
          const digest = toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', combined)));
          if (listed.sha256 && digest !== listed.sha256) throw Error('integrity');
          file = { path: listed.path, bytes: total, sha256: digest, archive: total, readers: 0 };
          data = { data: combined, torrent: new Uint8Array(0), ends: new Map() };
        } else {
          const downloaded = await download(book, format, fileLists, lists.connected.trackers, report, signal);
          file = downloaded.file;
          data = downloaded.contents;
        }
        signal.throwIfAborted();
        saved.set(
          book.id,
          await keep(entry, format, file, data).catch(() => {
            throw Error('disk');
          }),
        );
        booksChanged();
        // Ask the browser not to clear books when space runs low.
        void navigator.storage?.persist?.().catch(() => false);
        return { bytes: file.bytes, archive: file.archive, readers: file.readers };
      });
    },
    readItem: async (item) => {
      const copy = await open(item, 'text');
      return copy ? textOf(copy.data.data) : false;
    },
    seed: async (id) => {
      const entry = saved.get(itemOf(id));
      if (!entry) return false;
      return run({ id, action: 'seed', public: true }, async (report, signal) => {
        const files: [Format, Contents][] = [];
        for (const format of entry.book.formats) {
          if (!entry.files[format]) continue;
          const copy = await open(entry.book.id, format);
          if (!copy) throw Error('integrity');
          files.push([format, copy.data]);
        }
        return share(entry.book, files, lists.connected.trackers, report, signal);
      });
    },
    stop: () => Promise.resolve(stop()),
    me: me.actions,
    browser: {
      // Browsers show PDFs themselves, in a window of their own.
      openItem: async (item) => {
        const copy = await open(item, 'pdf');
        if (!copy) return false;
        const address = URL.createObjectURL(blob('pdf', copy.data));
        setTimeout(() => URL.revokeObjectURL(address), 60_000);
        return !!window.open(address);
      },
      file: async (item, format) => {
        const copy = await open(item, format).catch(() => undefined);
        return copy ? blob(format, copy.data) : false;
      },
      exportItem: async (item, format) => {
        const copy = await open(item, format);
        if (!copy) return false;
        const { title, year } = copy.entry.book;
        const name = title
          .replace(/[^\p{L}\p{N}\p{M} ,.'’()-]+/gu, ' ')
          .trim()
          .slice(0, 90);
        saveAs(blob(format, copy.data), name + (year ? ` (${year})` : '') + (endingOf(format, copy.entry.files[format]?.path ?? '') ?? endings[format]));
        return true;
      },
      removeItem: async (item) => {
        if (transfer && job?.id === PUBLIC + item) return false;
        const removed = await forget(item).then(
          () => true,
          () => false,
        );
        if (removed) {
          saved.delete(item);
          booksChanged();
        }
        if (job?.id === PUBLIC + item) job = null;
        update();
        return removed;
      },
      loadRest: () => worker.postMessage({ again: 'rest' }),
      isKept,
      saveSite: async (report) => {
        try {
          saveAs(await packSite(builtIn, others, report), 'peoples-archive-site.zip');
          return true;
        } catch {
          return false;
        }
      },
    },
  };
}
