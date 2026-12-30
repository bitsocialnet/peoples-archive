// The main process's side of two threads: the one that searches the reader's
// lists, and the one that reads Bitsocial, plus the BSIP-19 directory registry.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { readManifest } from '../../catalogue/format.ts';
import { Questions } from '../../catalogue/thread.ts';
import type { Answer, FromSearch } from '../../catalogue/thread.ts';
import { DirectoryRegistry } from '../../directories/registry.ts';
import { Lists } from '../../indexers/lists.ts';
import type { Env, NetworkThread } from '../../indexers/lists.ts';
import type { Asking } from '../../indexers/network.ts';
import type { Connections } from '../../src/lib/network.ts';
import type { Writer } from '../../talk/key.ts';

type Paths = {
  // The list that comes with the app, if there is one.
  catalogue?: string;
  // Where the search databases and the reader's choices are kept.
  search: string;
  settings: string;
  // The two threads.
  store: string;
  network: string;
};
const read = (file: string) => (existsSync(file) ? readFileSync(file, 'utf8') : undefined);
const isHex64 = (v: string) => /^[a-f0-9]{64}$/.test(v);

export class Shelf {
  readonly lists: Lists;
  readonly directories: DirectoryRegistry;
  private worker: Worker | undefined;
  private closing = false;
  private readonly paths: Paths;

  constructor(paths: Paths, me: () => Writer | undefined, changed: () => void, extras: Pick<Env, 'fetch' | 'pinIpfs' | 'askAround'> = {}) {
    this.paths = paths;
    const { catalogue } = paths;
    const manifest = catalogue && read(join(catalogue, 'manifest.json'));
    if (manifest) readManifest(manifest);
    // Lists that come with the app and wait until the reader adds them.
    const offered = ['gutenberg', 'highlights'].flatMap((key) => {
      const base = catalogue && join(catalogue, key);
      const text = base && read(join(base, 'manifest.json'));
      if (!text) return [];
      readManifest(text);
      return [[key, { manifest: text, base }] as const];
    });
    const partsDir = join(paths.settings, 'parts');
    const writeSetting = (name: string, text: string) => {
      mkdirSync(paths.settings, { recursive: true, mode: 0o700 });
      const file = join(paths.settings, name + '.json');
      writeFileSync(file + '.new', text, { mode: 0o600 });
      renameSync(file + '.new', file);
    };
    this.lists = new Lists({
      ...(manifest && { builtIn: { manifest, base: catalogue } }),
      extras: new Map(offered),
      search: (message) => this.worker?.postMessage(message),
      openNetwork: (settings) => this.openNetwork(settings),
      save: (name, text) => writeSetting(name, text),
      me,
      // Keep verified parts and covers on disk so mirrors and one-click takeovers work offline.
      kept: {
        get: async (digest) => {
          if (!isHex64(digest)) return undefined;
          const file = join(partsDir, digest + '.bin');
          if (!existsSync(file)) return undefined;
          const raw = await readFile(file);
          return new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength).slice();
        },
        put: async (digest, data) => {
          if (!isHex64(digest)) return;
          mkdirSync(partsDir, { recursive: true, mode: 0o700 });
          const file = join(partsDir, digest + '.bin');
          if (!existsSync(file)) await writeFile(file, data, { mode: 0o600 });
        },
        drop: async (digest) => {
          if (isHex64(digest)) await rm(join(partsDir, digest + '.bin'), { force: true });
        },
      },
      read: async (base, { sha256 }) => new Uint8Array(await readFile(join(base, sha256 + '.covers'))),
      readPart: async (base, { sha256 }) => {
        const raw = await readFile(join(base, sha256 + '.json.gz'));
        return new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength).slice();
      },
      fetch: extras.fetch,
      pinIpfs: extras.pinIpfs,
      askAround: extras.askAround,
      changed,
    });
    this.directories = new DirectoryRegistry({
      fetch: extras.fetch,
      save: (text) => writeSetting('directories', text),
      sync: {
        follow: (address) => this.lists.followCommunity(address),
        unfollow: (address) => this.lists.unfollowCommunity(address),
        drop: (key) => this.lists.drop(key),
      },
      changed,
    });
  }
  private openNetwork(settings: Connections): NetworkThread {
    const worker = new Worker(this.paths.network, { workerData: settings });
    const questions = new Questions<Asking>((question) => worker.postMessage(question));
    worker.on('message', (answer: Answer) => questions.receive(answer));
    worker.on('error', () => questions.stop());
    worker.on('exit', () => questions.stop());
    return {
      ask: (method, ...args) => questions.ask(method, ...args),
      close: () => worker.postMessage('close'),
    };
  }

  start(): void {
    const { settings } = this.paths;
    mkdirSync(settings, { recursive: true, mode: 0o700 });
    this.open();
    const kept = (name: string) => read(join(settings, name + '.json'));
    this.lists.start({ lists: kept('lists'), connections: kept('connections'), talk: kept('talk'), news: kept('news') });
    this.directories.load(kept('directories'));
  }
  // A thread that stops gets one more try.
  private open(again = true): void {
    const worker = new Worker(this.paths.store, { workerData: { home: this.paths.search } });
    this.worker = worker;
    worker.on('message', (message: FromSearch) => this.lists.receive(message));
    worker.on('error', () => {
      this.worker = undefined;
      if (this.closing) return;
      if (again) this.open(false);
      this.lists.stopped(again);
    });
  }

  async close(): Promise<void> {
    this.closing = true;
    this.lists.close();
    const { worker } = this;
    if (!worker) return;
    const gone = new Promise((resolve) => worker.once('exit', resolve));
    worker.postMessage('close');
    await gone;
  }
}
