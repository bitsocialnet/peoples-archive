import { connection, discover } from './bitsocial.mjs';
import { editions, editionKey, includeCached, matchingSwarm } from './catalogue.mjs';
import { Library } from './library.mjs';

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
    this.notify = notify;
  }

  async load() {
    this.indexes = await this.library.load();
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
      talk: this.talk,
      saved: this.library.rows().map((row) => ({ ...row, canSeed: !!this.activeSwarm(row.id) })),
      damaged: this.library.damaged,
      job: this.job,
      problem: this.problem,
    };
  }
  update() {
    if (!this.closing) this.notify(this.view());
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
    if (this.trial?.running && this.trial.phase !== 'ready') return false;
    if (this.transfer || this.refreshing || this.closing || typeof id !== 'string') return false;
    let source;
    if (action === 'download') {
      source = this.indexes.find((x) => x.author === key && x.books.some((b) => editionKey(b) === id));
      if (!source || this.library.saved.has(id)) return false;
    } else if (action !== 'seed' || !this.activeSwarm(id)) return false;
    const abort = new AbortController();
    const job = { id, action, key: source?.author, phase: 'starting' };
    const report = ({ event, peer, count }) => {
      if (!abort.signal.aborted && event === 'seeding') Object.assign(job, { phase: 'seeding', peer });
      else if (!abort.signal.aborted && event === 'connecting') job.phase = 'connecting';
      else if (!abort.signal.aborted && event === 'candidates') job.candidates = count;
      this.update();
    };
    this.problem = '';
    this.job = job;
    const done = (
      action === 'download'
        ? this.library.download(source, id, report, abort.signal)
        : this.library.seed(id, report, abort.signal, this.activeSwarm(id).routers)
    )
      .then((stats) => Object.assign(job, { ...stats, phase: 'complete' }))
      .catch((error) => {
        job.phase = abort.signal.aborted ? 'cancelled' : 'failed';
        job.reason = ['timeout', 'integrity'].includes(error.message) ? error.message : 'worker';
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
  }
}
