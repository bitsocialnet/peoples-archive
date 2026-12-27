// The main process's side of the store thread: one built-in catalogue.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { readManifest } from '../../catalogue/format.mjs';

export class Shelf {
  ready = 0;
  complete = false;
  failed = false;
  waiting = new Map();
  next = 0;

  constructor(folder, home, script, notify) {
    this.folder = folder;
    this.home = home;
    this.script = script;
    this.notify = notify;
    const text = readFileSync(join(folder, 'manifest.json'), 'utf8');
    this.manifest = readManifest(text);
    this.digest = createHash('sha256').update(text).digest('hex');
  }

  start(retry = true) {
    mkdirSync(this.home, { recursive: true, mode: 0o700 });
    // One file per manifest. Older ones, and any that would not open, are only caches.
    const name = this.digest.slice(0, 16) + '.sqlite';
    for (const file of readdirSync(this.home))
      if (/^[a-f0-9]{16}\.sqlite(-wal|-shm)?$/.test(file) && !file.startsWith(name))
        rmSync(join(this.home, file), { force: true });
    const file = join(this.home, name);
    const worker = new Worker(this.script, { workerData: { file, folder: this.folder } });
    this.worker = worker;
    worker.on('message', ({ event, id, result, failed, ready, complete }) => {
      if (event === 'progress') {
        Object.assign(this, { ready, complete });
        this.notify();
        return;
      }
      const { resolve, reject } = this.waiting.get(id);
      this.waiting.delete(id);
      if (failed) reject(Error('Search failed'));
      else resolve(result);
    });
    worker.on('error', () => {
      for (const { reject } of this.waiting.values()) reject(Error('Search stopped'));
      this.waiting.clear();
      if (retry && existsSync(file)) {
        for (const end of ['', '-wal', '-shm']) rmSync(file + end, { force: true });
        this.start(false);
      } else {
        this.failed = true;
        this.notify();
      }
    });
  }

  ask(method, ...args) {
    if (this.failed || !this.worker) return Promise.reject(Error('Search stopped'));
    const id = ++this.next;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      this.worker.postMessage({ id, method, args });
    });
  }

  view() {
    const { name, created, count, rights } = this.manifest;
    return { name, created, count, rights, ready: this.ready, complete: this.complete, failed: this.failed };
  }

  async close() {
    if (!this.worker || this.failed) return;
    const gone = new Promise((resolve) => this.worker.once('exit', resolve));
    this.worker.postMessage({ method: 'close' });
    await gone;
  }
}
