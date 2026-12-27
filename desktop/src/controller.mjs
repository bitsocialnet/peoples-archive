import { connection, discover } from './bitsocial.mjs';
import { editions, editionKey, includeCached, matchingSwarm } from './catalogue.mjs';
import { Items, kinds } from './items.mjs';
import { Library } from './library.mjs';

// Books from the built-in catalogue are named after their archive.org item.
const PUBLIC = 'ia/';
const reasons = ['timeout', 'integrity', 'changed', 'gone', 'network', 'format', 'size', 'disk'];
const text = (value, max) => (typeof value === 'string' ? value.slice(0, max) : '');
const filters = (query) => ({
  text: text(query.text, 160),
  language: text(query.language, 3),
  period: Number.isInteger(query.period) ? query.period : '',
  author: text(query.author, 200),
});

export class Controller {
  indexes = [];
  // Held for this session only, so a later removal by the community sticks.
  talk = [];
  title = '';
  connection = null;
  status = 'offline';
  job = null;
  problem = '';
  refreshing = null;
  transfer = null;
  limited = false;
  rejected = 0;
  closing = false;

  constructor(home, runtime, notify) {
    this.library = new Library(home, runtime);
    this.items = new Items(home, runtime);
    this.notify = notify;
  }

  async load() {
    this.indexes = await this.library.load();
    this.items.load();
    this.shelf?.start();
    if (this.indexes.length) this.status = 'cached';
  }

  view() {
    return {
      trial: this.trial?.phase ?? 'hidden',
      status: this.status,
      title: this.title,
      connected: !!this.connection,
      directory: this.connection?.directory ?? this.indexes[0]?.record.directory ?? '',
      limited: this.limited,
      rejected: this.rejected,
      indexes: this.indexes.map(({ head, author, status, record, books }) => ({
        ...head,
        key: author,
        status: status ?? 'checking',
        post: record.post,
        available: books.length,
      })),
      rows: editions(this.indexes),
      catalogue: this.shelf?.view() ?? null,
      talk: this.talk,
      saved: [
        ...this.library.rows().map((row) => ({ ...row, canSeed: !!this.activeSwarm(row.id) })),
        ...this.items.rows().map(({ book, files }) => ({ ...this.publicRow(book), files, canSeed: true })),
      ],
      damaged: this.library.damaged + this.items.damaged,
      job: this.job,
      problem: this.problem,
    };
  }
  update() {
    if (!this.closing) this.notify(this.view());
  }

  publicRow({ id, ...book }) {
    return { ...book, item: id, id: PUBLIC + id, sources: [] };
  }
  async search(query) {
    const { rows, total } = await this.shelf.ask('search', {
      ...filters(query),
      order: text(query.order, 10),
      offset: Number.isSafeInteger(query.offset) && query.offset > 0 ? Math.min(query.offset, 5000) : 0,
    });
    return { total, rows: rows.map((row) => this.publicRow(row)) };
  }
  async facets(query) {
    const chosen = filters(query);
    const names = ['language', 'period', 'author'];
    const groups = await Promise.all(names.map((name) => this.shelf.ask('facet', name, chosen)));
    return Object.fromEntries(names.map((name, i) => [name, groups[i]]));
  }

  // The renderer names a row. The book itself always comes from the catalogue.
  async fetch(id, { n, kind } = {}) {
    if (typeof id !== 'string' || !id.startsWith(PUBLIC) || !Object.hasOwn(kinds, kind)) return false;
    let book = this.items.saved.get(id.slice(PUBLIC.length))?.book;
    if (!book && this.shelf && Number.isSafeInteger(n)) book = await this.shelf.ask('get', n);
    if (book?.id !== id.slice(PUBLIC.length) || this.items.saved.get(book.id)?.files[kind]) return false;
    return this.run({ id, action: 'download', kind, public: true }, (report, signal) =>
      this.items.download(book, kind, report, signal),
    );
  }

  connect(options) {
    if (this.refreshing || this.transfer || this.closing) return false;
    let next;
    try {
      next = connection(options);
    } catch {
      return false;
    }
    if (this.indexes[0]?.record.directory !== next.directory) this.indexes = [];
    this.talk = [];
    this.connection = next;
    this.title = '';
    return this.refresh();
  }

  refresh() {
    if (!this.connection || this.refreshing || this.transfer || this.closing) return false;
    const abort = new AbortController();
    const previous = this.indexes.filter((x) => x.books.length).map((x) => ({ ...x, status: 'cached' }));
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

  activeSwarm(id) {
    const saved = this.library.saved.get(id);
    if (!this.connection || !saved) return;
    return matchingSwarm(this.indexes, saved.book);
  }

  start(action, id, key) {
    if (typeof id !== 'string') return false;
    if (action === 'seed' && id.startsWith(PUBLIC)) {
      const item = id.slice(PUBLIC.length);
      if (!this.items.saved.has(item)) return false;
      return this.run({ id, action, public: true }, (report, signal) =>
        this.items.share(item, report, signal),
      );
    }
    let source;
    if (action === 'download') {
      source = this.indexes.find((x) => x.author === key && x.books.some((b) => editionKey(b) === id));
      if (!source || this.library.saved.has(id)) return false;
    } else if (action !== 'seed' || !this.activeSwarm(id)) return false;
    return this.run({ id, action, key: source?.author }, (report, signal) =>
      action === 'download'
        ? this.library.download(source, id, report, signal)
        : this.library.seed(id, report, signal, this.activeSwarm(id).routers),
    );
  }

  // One transfer at a time.
  run(details, task) {
    if (this.trial?.running && this.trial.phase !== 'ready') return false;
    if (this.transfer || this.refreshing || this.closing) return false;
    const abort = new AbortController();
    const job = { ...details, phase: 'starting' };
    const report = ({ event, peer, count, bytes, done, total, readers, uploaded }) => {
      if (abort.signal.aborted) return;
      if (event === 'seeding') Object.assign(job, { phase: 'seeding', peer });
      else if (event === 'connecting') job.phase = 'connecting';
      else if (event === 'candidates') job.candidates = count;
      else if (event === 'found')
        Object.assign(job, { phase: 'receiving', bytes, done: 0, total: bytes, readers: 0 });
      else if (event === 'progress') Object.assign(job, { done, total, readers });
      else if (event === 'sharing') Object.assign(job, { uploaded, readers });
      this.update();
    };
    this.problem = '';
    this.job = job;
    const done = task(report, abort.signal)
      .then((stats) => Object.assign(job, { ...stats, phase: 'complete' }))
      .catch((error) => {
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

  stop() {
    if (!this.transfer) return false;
    this.job.phase = 'stopping';
    this.transfer.abort.abort();
    this.update();
    return true;
  }

  async close() {
    this.closing = true;
    const tasks = [this.refreshing, this.transfer].filter(Boolean);
    for (const task of tasks) task.abort.abort();
    await Promise.allSettled(tasks.map((task) => task.done));
    await this.trial?.close();
    await this.shelf?.close();
  }
}
