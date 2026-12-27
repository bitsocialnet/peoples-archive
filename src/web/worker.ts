// Holds the catalogue in memory and answers searches. The most used books come
// first and by themselves. The rest are fetched when the reader asks for them.
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import type { PreparedStatement } from '@sqlite.org/sqlite-wasm';
import { MAX_PART_TEXT, decodePart, toHex } from '../../catalogue/format.ts';
import type { Part } from '../../catalogue/format.ts';
import { Store } from '../../catalogue/store.ts';
import type { Database, Row, Statement, Value } from '../../catalogue/store.ts';
import { respond } from '../../catalogue/thread.ts';
import type { Question } from '../../catalogue/thread.ts';
import type { FromWorker } from './library.ts';

// 100,000 books, about 7 MB.
const FIRST_PARTS = 5;
type Request = Question | { open: string } | 'rest';
const send = (message: FromWorker) => self.postMessage(message);

function statement(prepared: PreparedStatement): Statement {
  const using = <T>(values: Value[], read: () => T): T => {
    if (values.length) prepared.bind(values);
    try {
      return read();
    } finally {
      prepared.reset(true);
    }
  };
  const all = (values: Value[], limit = Infinity) =>
    using(values, () => {
      const rows: Row[] = [];
      while (rows.length < limit && prepared.step()) rows.push(prepared.get({}));
      return rows;
    });
  return {
    run: (...values) => using(values, () => prepared.step()),
    get: (...values) => all(values, 1)[0],
    all: (...values) => all(values),
  };
}
async function database(): Promise<Database> {
  const sqlite = await sqlite3InitModule();
  const db = new sqlite.oo1.DB(':memory:');
  return { exec: (sql) => db.exec(sql), prepare: (sql) => statement(db.prepare(sql)), close: () => db.close() };
}

// Parts are named by their digest, so a copy from an earlier visit never goes stale.
async function fetchPart(base: string, { sha256, bytes, count }: Part) {
  const url = base + sha256 + '.part';
  const cache = await caches.open('catalogue').catch(() => undefined);
  const kept = await cache?.match(url);
  const response = kept ?? (await fetch(url));
  if (!response.ok) throw Error('Part unavailable');
  const data = await response.arrayBuffer();
  if (data.byteLength !== bytes || toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', data))) !== sha256) {
    await cache?.delete(url);
    throw Error('Part integrity');
  }
  // A browser may refuse the space. The catalogue then only lasts for this visit.
  if (!kept) await cache?.put(url, new Response(data)).catch(() => {});
  return decodePart(await unpack(data), count);
}
async function unpack(data: ArrayBuffer): Promise<string> {
  const text = new TextDecoder('utf-8', { fatal: true });
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  let result = '';
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return result + text.decode();
    size += value.byteLength;
    if (size > MAX_PART_TEXT) throw Error('Part size');
    result += text.decode(value, { stream: true });
  }
}

let store: Store | undefined;
let base = '';
let wanted = FIRST_PARTS;
function progress(loading: boolean) {
  if (!store) return;
  const { ready, complete, parts, manifest } = store;
  const rest = loading || complete ? undefined : manifest.parts.slice(parts).reduce((n, p) => n + p.bytes, 0);
  send({ event: 'progress', ready, complete, rest });
}
let loading = false;
async function load() {
  if (!store || loading) return;
  loading = true;
  try {
    while (store.next && store.parts < wanted) {
      store.insert(await fetchPart(base, store.next));
      progress(store.parts < wanted);
    }
  } catch (error) {
    // The books that did arrive stay searchable, and the rest can be asked for again.
    if (!store.parts) throw error;
    progress(false);
  }
  loading = false;
}
async function open(folder: string) {
  base = folder;
  const response = await fetch(base + 'manifest.json');
  // A site without a catalogue may answer any address with its front page.
  if (!response.ok || response.headers.get('content-type')?.includes('html')) {
    send({ event: 'missing' });
    return;
  }
  store = new Store(await database(), await response.text());
  send({ event: 'opened', manifest: store.manifest });
  await load();
}
const failed = () => send({ event: 'failed' });

self.addEventListener('message', ({ data }: MessageEvent<Request>) => {
  if (data === 'rest') {
    wanted = Infinity;
    load().catch(failed);
  } else if ('open' in data) open(data.open).catch(failed);
  else if (store) send(respond(store, data));
});
