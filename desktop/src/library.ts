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
import type { Edition } from '../../src/bridge.ts';
import { editionKey, editions, MAX_INDEXERS, restore, sha } from './catalogue.ts';
import type { CatalogueBook, Index, IndexRecord } from './catalogue.ts';

// One line from a Python worker.
export type WorkerEvent = {
  event: string;
  peer?: string;
  count?: number;
  bytes?: number;
  done?: number;
  total?: number;
  readers?: number;
  uploaded?: number;
  downloaded?: number;
  archive?: number;
  path?: string;
  sha256?: string;
  reason?: string;
};
export type Report = (event: WorkerEvent) => void;
type Transfer = { downloaded: number; uploaded: number };
type Saved = { index: Index; book: CatalogueBook; path: string; downloaded: number };
const whole = (n: unknown): n is number => Number.isSafeInteger(n);

const hex = /^[a-f0-9]{64}$/;
export function regular(file: string, limit: number): Buffer {
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > limit) throw Error('Invalid local file');
    return readFileSync(fd);
  } finally {
    closeSync(fd);
  }
}

function validate(path: string, book: CatalogueBook): Buffer {
  const bytes = regular(path, book.bytes);
  if (bytes.length !== book.bytes || sha(bytes) !== book.sha256) throw Error('Book integrity');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (text.includes('\0') || Number(text.slice(0, 4096).match(/\[ebook #(\d+)\]/i)?.[1]) !== book.pg) throw Error('Wrong edition');
  return bytes;
}

export function ensure(path: string): string {
  mkdirSync(path, { recursive: true, mode: 0o700 });
  if (!lstatSync(path).isDirectory()) throw Error('Invalid storage');
  return realpathSync(path);
}

// The worker gets one checked record over a pipe and a new private working
// directory. No PKC credentials, HTTP source, path from the renderer or shell.
async function worker(runtime: string, folder: string, book: CatalogueBook, action: 'download' | 'seed', report: Report, signal: AbortSignal): Promise<Transfer> {
  const limit = action === 'seed' ? 86425000 : 45000;
  const { downloaded, uploaded } = await job(runtime, 'torrent.py', folder, { action, book }, { limit, report, signal });
  if (!whole(downloaded) || !whole(uploaded)) throw Error('worker');
  return { downloaded, uploaded };
}

// Run one Python job and return its "complete" event. `limit` bounds the whole
// job; `idle` bounds the time between two events.
type Limits = { report: Report; signal: AbortSignal } & ({ limit: number; idle?: undefined } | { limit?: undefined; idle: number });
export function job(runtime: string, script: string, folder: string, request: object, { limit, idle, report, signal }: Limits): Promise<WorkerEvent> {
  signal.throwIfAborted();
  const child = spawn(join(runtime, 'python/bin/python3.11'), ['-IBS', join(runtime, script)], {
    cwd: folder,
    stdio: ['pipe', 'pipe', 'ignore'],
    env: { HOME: folder, PATH: '/usr/bin:/bin', TMPDIR: folder },
  });
  return new Promise((resolve, reject) => {
    let result: WorkerEvent | undefined;
    let reason = 'worker';
    let kill: NodeJS.Timeout | undefined;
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
        const event = JSON.parse(line) as WorkerEvent;
        if (idle) watchdog.refresh();
        if (event.event === 'complete') result = event;
        else if (event.event === 'error') reason = event.reason ?? 'worker';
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
  readonly saved = new Map<string, Saved>();
  damaged = 0;
  readonly books: string;
  private readonly root: string;
  private readonly runtime: string;
  constructor(home: string, runtime: string) {
    this.root = ensure(home);
    this.books = ensure(join(this.root, 'books'));
    this.runtime = runtime;
  }

  async load(): Promise<Index[]> {
    for (const entry of readdirSync(this.books, { withFileTypes: true })) {
      if (!entry.isDirectory() || !hex.test(entry.name)) continue;
      const folder = join(this.books, entry.name);
      try {
        const { record, downloaded } = JSON.parse(regular(join(folder, 'source.json'), 512 * 1024).toString('utf8')) as { record: IndexRecord; downloaded: unknown };
        const index = await restore(record);
        const book = index.books.find((b) => editionKey(b) === entry.name);
        if (!book || !whole(downloaded) || downloaded < book.bytes) throw Error('Invalid receipt');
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
      const records = JSON.parse(regular(file, 12 * 1024 * 1024).toString('utf8')) as unknown;
      if (!Array.isArray(records) || records.length > MAX_INDEXERS) throw Error();
      const verified = await Promise.allSettled((records as IndexRecord[]).map(restore));
      return verified.filter((r) => r.status === 'fulfilled').map((r) => ({ ...r.value, status: 'cached' as const }));
    } catch {
      return [];
    }
  }

  remember(indexes: Index[]): void {
    const records = indexes.filter((x) => x.books.length).map((x) => x.record);
    const tmp = mkdtempSync(join(this.root, '.update-'));
    try {
      writeFileSync(join(tmp, 'catalogue'), JSON.stringify(records), { mode: 0o600, flag: 'wx' });
      renameSync(join(tmp, 'catalogue'), join(this.root, 'catalogue.json'));
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }

  rows(): Edition[] {
    return [...this.saved.entries()].flatMap(([id, { index, downloaded }]) =>
      editions([index])
        .filter((b) => b.id === id)
        .map((b) => ({ ...b, downloaded })),
    );
  }

  open(id: string): { path: string; bytes: Buffer } {
    const saved = this.saved.get(id);
    if (!saved || !lstatSync(join(this.books, id)).isDirectory()) throw Error('Unknown book');
    return { path: saved.path, bytes: validate(saved.path, saved.book) };
  }

  async download(index: Index, id: string, report: Report, signal: AbortSignal): Promise<Transfer> {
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
      writeFileSync(join(staged, 'source.json'), JSON.stringify({ record: index.record, downloaded: stats.downloaded }), { mode: 0o600, flag: 'wx' });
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

  async seed(id: string, report: Report, signal: AbortSignal, routers?: number[]): Promise<Transfer> {
    const { bytes } = this.open(id);
    const book = this.saved.get(id)?.book;
    if (!book) throw Error('Unknown book');
    const stage = mkdtempSync(join(this.root, '.seed-'));
    try {
      const folder = ensure(join(stage, 'pg-' + book.pg));
      writeFileSync(join(folder, 'book.txt'), bytes, { mode: 0o600, flag: 'wx' });
      return await worker(this.runtime, stage, { ...book, routers: routers ?? book.routers }, 'seed', report, signal);
    } finally {
      rmSync(stage, { recursive: true, force: true });
    }
  }
}
