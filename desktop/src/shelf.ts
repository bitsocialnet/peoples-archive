// The main process's side of the store thread: one built-in catalogue.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { readManifest } from '../../catalogue/format.ts';
import type { Manifest } from '../../catalogue/format.ts';
import { Questions } from '../../catalogue/thread.ts';
import type { Answer, Progress } from '../../catalogue/thread.ts';
import type { CatalogueInfo } from '../../src/bridge.ts';

export class Shelf {
  ready = 0;
  complete = false;
  failed = false;
  private readonly questions = new Questions((question) => this.worker?.postMessage(question));
  private worker: Worker | undefined;
  private readonly folder: string;
  private readonly home: string;
  private readonly script: string;
  private readonly notify: () => void;
  private readonly manifest: Manifest;
  private readonly digest: string;

  constructor(folder: string, home: string, script: string, notify: () => void) {
    this.folder = folder;
    this.home = home;
    this.script = script;
    this.notify = notify;
    const text = readFileSync(join(folder, 'manifest.json'), 'utf8');
    this.manifest = readManifest(text);
    this.digest = createHash('sha256').update(text).digest('hex');
  }

  start(retry = true): void {
    mkdirSync(this.home, { recursive: true, mode: 0o700 });
    // One file per manifest. Older ones, and any that would not open, are only caches.
    const name = this.digest.slice(0, 16) + '.sqlite';
    for (const file of readdirSync(this.home))
      if (/^[a-f0-9]{16}\.sqlite(-wal|-shm)?$/.test(file) && !file.startsWith(name)) rmSync(join(this.home, file), { force: true });
    const file = join(this.home, name);
    const worker = new Worker(this.script, { workerData: { file, folder: this.folder } });
    this.worker = worker;
    worker.on('message', (answer: Answer | Progress) => {
      if ('event' in answer) {
        this.ready = answer.ready;
        this.complete = answer.complete;
        this.notify();
      } else this.questions.receive(answer);
    });
    worker.on('error', () => {
      this.questions.stop();
      if (retry && existsSync(file)) {
        for (const end of ['', '-wal', '-shm']) rmSync(file + end, { force: true });
        this.start(false);
      } else {
        this.failed = true;
        this.notify();
      }
    });
  }

  ask: Questions['ask'] = async (method, ...args) => {
    if (this.failed || !this.worker) throw Error('Search stopped');
    return this.questions.ask(method, ...args);
  };

  view(): CatalogueInfo {
    const { name, created, count, rights } = this.manifest;
    return { name, created, count, rights, ready: this.ready, complete: this.complete, failed: this.failed };
  }

  async close(): Promise<void> {
    const { worker } = this;
    if (!worker || this.failed) return;
    const gone = new Promise((resolve) => worker.once('exit', resolve));
    worker.postMessage('close');
    await gone;
  }
}
