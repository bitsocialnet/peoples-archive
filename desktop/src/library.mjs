import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import {
  constants,
  closeSync,
  existsSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { editionKey, editions, MAX_INDEXERS, restore, sha } from './catalogue.mjs';

const hex = /^[a-f0-9]{64}$/;
export function regular(file, limit) {
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > limit) throw Error('Invalid local file');
    return readFileSync(fd);
  } finally {
    closeSync(fd);
  }
}

function validate(path, book) {
  const bytes = regular(path, book.bytes);
  if (bytes.length !== book.bytes || sha(bytes) !== book.sha256) throw Error('Book integrity');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (text.includes('\0') || Number(text.slice(0, 4096).match(/\[ebook #(\d+)\]/i)?.[1]) !== book.pg)
    throw Error('Wrong edition');
  return bytes;
}

export function ensure(path) {
  mkdirSync(path, { recursive: true, mode: 0o700 });
  if (!lstatSync(path).isDirectory()) throw Error('Invalid storage');
  return realpathSync(path);
}

// The worker gets one checked record over a pipe and a new private working
// directory. No PKC credentials, HTTP source, path from the renderer or shell.
async function worker(runtime, folder, book, action, report, signal) {
  const limit = action === 'seed' ? 86425000 : 45000;
  const result = await job(runtime, 'torrent.py', folder, { action, book }, { limit, report, signal });
  if (!Number.isSafeInteger(result.downloaded) || !Number.isSafeInteger(result.uploaded))
    throw Error('worker');
  return { downloaded: result.downloaded, uploaded: result.uploaded };
}

// Run one Python job and return its "complete" event. `limit` bounds the whole
// job; `idle` bounds the time between two events.
export function job(runtime, script, folder, request, { limit, idle, report, signal }) {
  signal.throwIfAborted();
  const child = spawn(join(runtime, 'python/bin/python3.11'), ['-IBS', join(runtime, script)], {
    cwd: folder,
    stdio: ['pipe', 'pipe', 'ignore'],
    env: { HOME: folder, PATH: '/usr/bin:/bin', TMPDIR: folder },
  });
  return new Promise((resolve, reject) => {
    let result,
      reason = 'worker',
      kill;
    const stop = () => {
      child.stdin.end();
      kill ??= setTimeout(() => child.kill('SIGKILL'), 3000);
    };
    signal.addEventListener('abort', stop, { once: true });
    const watchdog = setTimeout(stop, limit ?? idle);
    child.stdin.on('error', () => {});
    child.on('error', () => {
      reason = 'worker';
    });
    const lines = createInterface({ input: child.stdout });
    lines.on('line', (line) => {
      try {
        const event = JSON.parse(line);
        if (idle) watchdog.refresh();
        if (event.event === 'complete') result = event;
        else if (event.event === 'error') reason = event.reason;
        else if (!signal.aborted) report(event);
      } catch {
        stop();
      }
    });
    child.once('close', (code) => {
      clearTimeout(watchdog);
      clearTimeout(kill);
      signal.removeEventListener('abort', stop);
      if (!code && result) resolve(result);
      else reject(Error(reason));
    });
    child.stdin.write(JSON.stringify(request) + '\n');
  });
}

export class Library {
  saved = new Map();
  damaged = 0;
  constructor(home, runtime) {
    this.root = ensure(home);
    this.books = ensure(join(this.root, 'books'));
    this.runtime = runtime;
  }

  async load() {
    for (const entry of readdirSync(this.books, { withFileTypes: true })) {
      if (!entry.isDirectory() || !hex.test(entry.name)) continue;
      const folder = join(this.books, entry.name);
      try {
        const { record, downloaded } = JSON.parse(regular(join(folder, 'source.json'), 512 * 1024));
        const index = await restore(record);
        const book = index.books.find((b) => editionKey(b) === entry.name);
        if (!book || !Number.isSafeInteger(downloaded) || downloaded < book.bytes)
          throw Error('Invalid receipt');
        const path = join(folder, 'book.txt');
        validate(path, book);
        this.saved.set(entry.name, { index, book, path, downloaded });
      } catch {
        this.damaged++;
      }
    }
    const file = join(this.root, 'catalogue.json');
    if (!existsSync(file)) return [];
    try {
      const records = JSON.parse(regular(file, 12 * 1024 * 1024));
      if (!Array.isArray(records) || records.length > MAX_INDEXERS) throw Error();
      const verified = await Promise.allSettled(records.map(restore));
      return verified.filter((r) => r.status === 'fulfilled').map((r) => ({ ...r.value, status: 'cached' }));
    } catch {
      return [];
    }
  }

  remember(indexes) {
    const records = indexes.filter((x) => x.books.length).map((x) => x.record);
    const tmp = mkdtempSync(join(this.root, '.update-'));
    try {
      writeFileSync(join(tmp, 'catalogue'), JSON.stringify(records), { mode: 0o600, flag: 'wx' });
      renameSync(join(tmp, 'catalogue'), join(this.root, 'catalogue.json'));
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }

  rows() {
    return [...this.saved.entries()].map(([id, { index, downloaded }]) => ({
      ...editions([index]).find((b) => b.id === id),
      downloaded,
    }));
  }

  open(id) {
    const saved = this.saved.get(id);
    if (!saved || !lstatSync(join(this.books, id)).isDirectory()) throw Error('Unknown book');
    return { path: saved.path, bytes: validate(saved.path, saved.book) };
  }

  async download(index, id, report, signal) {
    const book = index.books.find((b) => editionKey(b) === id);
    if (!book || this.saved.has(id)) throw Error('Unavailable');
    const stage = mkdtempSync(join(this.root, '.receive-'));
    try {
      const stats = await worker(this.runtime, stage, book, 'download', report, signal);
      signal.throwIfAborted();
      if (stats.downloaded < book.bytes) throw Error('integrity');
      const staged = join(stage, 'pg-' + book.pg);
      if (!lstatSync(staged).isDirectory()) throw Error('integrity');
      validate(join(staged, 'book.txt'), book);
      writeFileSync(
        join(staged, 'source.json'),
        JSON.stringify({ record: index.record, downloaded: stats.downloaded }),
        { mode: 0o600, flag: 'wx' },
      );
      const destination = join(this.books, id);
      // A damaged download can be replaced only after a new copy checks out.
      // Preserve the damaged folder for inspection rather than overwriting it.
      if (existsSync(destination)) {
        const quarantine = mkdtempSync(join(this.root, '.damaged-'));
        renameSync(destination, join(quarantine, id));
        if (this.damaged) this.damaged--;
      }
      renameSync(staged, destination);
      this.saved.set(id, { index, book, path: join(destination, 'book.txt'), downloaded: stats.downloaded });
      return stats;
    } finally {
      rmSync(stage, { recursive: true, force: true });
    }
  }

  async seed(id, report, signal, routers) {
    const { bytes } = this.open(id);
    const { book } = this.saved.get(id);
    const stage = mkdtempSync(join(this.root, '.seed-'));
    try {
      const folder = ensure(join(stage, 'pg-' + book.pg));
      writeFileSync(join(folder, 'book.txt'), bytes, { mode: 0o600, flag: 'wx' });
      return await worker(
        this.runtime,
        stage,
        { ...book, routers: routers ?? book.routers },
        'seed',
        report,
        signal,
      );
    } finally {
      rmSync(stage, { recursive: true, force: true });
    }
  }
}
