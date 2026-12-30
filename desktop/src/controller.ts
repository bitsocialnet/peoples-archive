import { isDirectBook, isFormat, isKind } from '../../catalogue/format.ts';
import type { Book } from '../../catalogue/format.ts';
import { facetNames, isOrder } from '../../catalogue/store.ts';
import type { Filters } from '../../catalogue/store.ts';
import { DirectoryRegistry } from '../../directories/registry.ts';
import type { Facets, FoundBooks, IndexInfo, Job, Message, View } from '../../src/bridge.ts';
import { sizesIn } from '../../src/lib/formats.ts';
import type { FileLists, Sizes } from '../../src/lib/formats.ts';
import { readerTrackers } from '../../src/lib/network.ts';
import { PUBLIC, toPublicBook } from '../../src/lib/public-book.ts';
import { connection, discover } from './bitsocial.ts';
import type { Connection } from './bitsocial.ts';
import { editions, editionKey, includeCached, matchingSwarm } from './catalogue.ts';
import type { CatalogueBook, Index } from './catalogue.ts';
import { Items } from './items.ts';
import { Library } from './library.ts';
import type { Report } from './library.ts';
import type { People } from './people.ts';
import type { Shelf } from './shelf.ts';
import type { Trial } from './trial.ts';
import type { openMe } from '../../talk/me.ts';

// Books from the built-in catalogue are named after their archive.org item.
const reasons = ['timeout', 'integrity', 'changed', 'gone', 'network', 'format', 'size', 'disk'];
const emptyDirectories = new DirectoryRegistry({ save: () => {}, changed: () => {} }).view();
// The interface's requests arrive over IPC, so nothing about them is taken for granted.
type Unchecked = Record<string, unknown>;
type Task = { abort: AbortController; done: Promise<unknown> };
const asked = (query: unknown): Unchecked => (query !== null && typeof query === 'object' ? (query as Unchecked) : {});
const text = (value: unknown, max: number) => (typeof value === 'string' ? value.slice(0, max) : '');
const filters = (query: Unchecked): Filters & { list: string } => ({
  text: text(query.text, 160),
  language: text(query.language, 3),
  period: typeof query.period === 'number' && Number.isInteger(query.period) ? query.period : '',
  author: text(query.author, 200),
  format: isFormat(query.format) ? query.format : '',
  kind: isKind(query.kind) ? query.kind : '',
  list: text(query.list, 300),
});

export class Controller {
  indexes: Index[] = [];
  // Held for this session only, so a later removal by the community sticks.
  talk: Message[] = [];
  title = '';
  connection: Connection | null = null;
  status: View['status'] = 'offline';
  job: Job | null = null;
  problem: View['problem'] = '';
  refreshing: Task | null = null;
  transfer: Task | null = null;
  trial?: Trial;
  shelf?: Shelf;
  fileLists?: FileLists;
  people?: People;
  me?: ReturnType<typeof openMe>;
  limited = false;
  rejected = 0;
  closing = false;

  readonly library: Library;
  readonly items: Items;
  private readonly notify: (view: View) => void;

  constructor(home: string, runtime: string, notify: (view: View) => void) {
    this.library = new Library(home, runtime);
    this.items = new Items(home, runtime);
    this.notify = notify;
  }

  async load(): Promise<void> {
    this.indexes = await this.library.load();
    this.items.load();
    this.shelf?.start();
    this.people?.start();
    if (this.indexes.length) this.status = 'cached';
  }

  view(): View {
    const lists = this.shelf?.lists.view() ?? { lists: [], catalogue: null, suggestions: [], news: [], shared: [], talk: [], topics: [], talked: [], rooms: [] };
    return {
      trial: this.trial?.phase ?? 'hidden',
      status: this.status,
      title: this.title,
      connected: !!this.connection,
      directory: this.connection?.directory ?? this.indexes[0]?.record.directory ?? '',
      limited: this.limited,
      rejected: this.rejected,
      indexes: this.indexes.map(({ head, author, status, record, books }): IndexInfo => ({
        ...head,
        key: author,
        status: status ?? 'checking',
        post: record.post,
        available: books.length,
      })),
      rows: editions(this.indexes),
      ...lists,
      talk: [...this.talk, ...lists.talk],
      ...(this.me?.view() ?? { me: null, earlier: [], service: '' }),
      saved: [
        ...this.library.rows().map((row) => ({ ...row, canSeed: !!this.activeSwarm(row.id) })),
        ...this.items.rows().map(({ book, files, lists }) => ({ ...toPublicBook(book), lists, files, canSeed: !isDirectBook(book) })),
      ],
      damaged: this.library.damaged + this.items.damaged,
      job: this.job,
      problem: this.problem,
      people: this.people?.view() ?? null,
      directories: this.shelf?.directories.view() ?? emptyDirectories,
    };
  }
  // The interface may load the pictures of profiles that it shows, and no others.
  isPicture(url: string): boolean {
    return !!url && (this.me?.view().me?.profile?.page.picture === url || !!this.people?.hasPicture(url));
  }
  update(): void {
    if (!this.closing) this.notify(this.view());
  }

  async search(request: unknown): Promise<FoundBooks | false> {
    if (!this.shelf) return false;
    const query = asked(request);
    const { order, offset } = query;
    const { rows, total } = await this.shelf.lists.questions.ask('search', {
      ...filters(query),
      order: isOrder(order) ? order : 'used',
      offset: typeof offset === 'number' && Number.isSafeInteger(offset) && offset > 0 ? Math.min(offset, 5000) : 0,
    });
    return { total, rows: rows.map(toPublicBook) };
  }
  async facets(request: unknown, only: unknown): Promise<Facets | false> {
    return this.shelf
      ? this.shelf.lists.facets(
          filters(asked(request)),
          facetNames.find((name) => name === only),
        )
      : false;
  }

  // The renderer names a row. The book itself always comes from a list, or from the saved copy.
  private async described(id: unknown, at: unknown): Promise<{ book: Book; lists?: string[] } | undefined> {
    if (typeof id !== 'string' || !id.startsWith(PUBLIC)) return undefined;
    const item = id.slice(PUBLIC.length);
    const saved = this.items.saved.get(item);
    const { list, n } = asked(at);
    if (saved || !this.shelf || typeof list !== 'string' || !Number.isSafeInteger(n)) return saved;
    const found = await this.shelf.lists.questions.ask('get', list, Number(n));
    return found?.id === item ? { book: found, lists: found.lists } : undefined;
  }
  async sizes(id: unknown, at: unknown): Promise<Sizes | false> {
    const { book } = (await this.described(id, at)) ?? {};
    if (!book || book.files) return false;
    const torrent = await (this.items.saved.has(book.id) ? this.items.torrent(book.id) : this.fileLists?.get(book));
    return torrent ? sizesIn(torrent, book, book.formats) : false;
  }
  async fetch(id: unknown, request: unknown): Promise<boolean> {
    const { at, format } = asked(request);
    const { book, lists } = (await this.described(id, at)) ?? {};
    if (!book || !isFormat(format) || this.items.saved.get(book.id)?.files[format]) return false;
    return this.run({ id: PUBLIC + book.id, action: 'download', format, public: true }, (report, signal) =>
      this.items.download(book, lists, format, this.trackers, report, signal),
    );
  }
  private get trackers(): string[] {
    return this.shelf?.lists.connected.trackers ?? readerTrackers;
  }

  connect(options: unknown): boolean {
    if (this.refreshing || this.transfer || this.closing) return false;
    let next: Connection;
    try {
      next = connection(asked(options));
    } catch {
      return false;
    }
    if (this.indexes[0]?.record.directory !== next.directory) this.indexes = [];
    this.talk = [];
    this.connection = next;
    this.title = '';
    return this.refresh();
  }

  refresh(): boolean {
    if (!this.connection || this.refreshing || this.transfer || this.closing) return false;
    const abort = new AbortController();
    const previous = this.indexes.filter((x) => x.books.length).map((x) => ({ ...x, status: 'cached' as const }));
    this.status = 'syncing';
    this.problem = '';
    this.job = null;
    this.indexes = previous;
    const done = discover(this.connection, {
      signal: abort.signal,
      onProgress: (result) => {
        this.indexes = includeCached(result.indexes, previous);
        this.talk = result.talk;
        this.title = result.title;
        this.rejected = result.rejected;
        this.limited = result.limited;
        this.update();
      },
    })
      .then((result) => {
        this.indexes = includeCached(result.indexes, previous);
        this.status = 'online';
        try {
          this.library.remember(this.indexes);
        } catch {
          this.problem = 'cache';
        }
      })
      .catch(() => {
        this.indexes = previous;
        this.status = previous.length ? 'cached' : 'offline';
        this.problem = 'connection';
      })
      .finally(() => {
        this.refreshing = null;
        this.update();
      });
    this.refreshing = { abort, done };
    this.update();
    return true;
  }

  private activeSwarm(id: string): CatalogueBook | undefined {
    const saved = this.library.saved.get(id);
    if (!this.connection || !saved) return undefined;
    return matchingSwarm(this.indexes, saved.book);
  }

  start(action: Job['action'], id: unknown, key: unknown): boolean {
    if (typeof id !== 'string') return false;
    if (action === 'seed' && id.startsWith(PUBLIC)) {
      const item = id.slice(PUBLIC.length);
      if (!this.items.saved.has(item)) return false;
      return this.run({ id, action, public: true }, (report, signal) => this.items.share(item, this.trackers, report, signal));
    }
    if (action === 'download') {
      const source = this.indexes.find((x) => x.author === key && x.books.some((b) => editionKey(b) === id));
      if (!source || this.library.saved.has(id)) return false;
      return this.run({ id, action, key: source.author }, (report, signal) => this.library.download(source, id, report, signal));
    }
    const swarm = this.activeSwarm(id);
    if (!swarm) return false;
    return this.run({ id, action }, (report, signal) => this.library.seed(id, report, signal, swarm.routers));
  }

  // One transfer at a time.
  private run(details: Omit<Job, 'phase'>, task: (report: Report, signal: AbortSignal) => Promise<Partial<Job>>): boolean {
    if (this.trial?.running && this.trial.phase !== 'ready') return false;
    if (this.transfer || this.refreshing || this.closing) return false;
    const abort = new AbortController();
    const job: Job = { ...details, phase: 'starting' };
    const report: Report = ({ event, peer, count, bytes, done, total, readers, uploaded }) => {
      if (abort.signal.aborted) return;
      if (event === 'seeding') Object.assign(job, { phase: 'seeding', peer });
      else if (event === 'connecting') job.phase = 'connecting';
      else if (event === 'candidates') job.candidates = count;
      else if (event === 'found') Object.assign(job, { phase: 'receiving', bytes, done: 0, total: bytes, readers: 0 });
      else if (event === 'progress') Object.assign(job, { done, total, readers });
      else if (event === 'sharing') Object.assign(job, { uploaded, readers });
      this.update();
    };
    this.problem = '';
    this.job = job;
    const done = task(report, abort.signal)
      .then((stats) => Object.assign(job, { ...stats, phase: 'complete' }))
      .catch((error: Error) => {
        job.phase = abort.signal.aborted ? 'cancelled' : 'failed';
        job.reason = reasons.includes(error.message) ? error.message : 'worker';
      })
      .finally(() => {
        this.transfer = null;
        this.update();
      });
    this.transfer = { abort, done };
    this.update();
    return true;
  }

  stop(): boolean {
    if (!this.transfer || !this.job) return false;
    this.job.phase = 'stopping';
    this.transfer.abort.abort();
    this.update();
    return true;
  }

  async close(): Promise<void> {
    this.closing = true;
    const tasks = [this.refreshing, this.transfer].filter((task) => task !== null);
    for (const task of tasks) task.abort.abort();
    await Promise.allSettled(tasks.map((task) => task.done));
    await this.trial?.close();
    await Promise.all([this.shelf?.close(), this.people?.close()]);
  }
}
