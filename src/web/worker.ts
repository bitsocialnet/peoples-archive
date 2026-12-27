// Holds the lists in memory and answers searches. The most used books come first
// and by themselves. The rest are fetched when the reader asks for them.
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import type { PreparedStatement } from '@sqlite.org/sqlite-wasm';
import { MAX_PART_TEXT, decodePart, toHex } from '../../catalogue/format.ts';
import type { Part } from '../../catalogue/format.ts';
import { Shelves } from '../../catalogue/shelves.ts';
import { Store } from '../../catalogue/store.ts';
import type { Database, Row, Statement, Value } from '../../catalogue/store.ts';
import { respond, searching } from '../../catalogue/thread.ts';
import type { FromSearch, Listed, ToSearch } from '../../catalogue/thread.ts';

// 100,000 books, about 7 MB.
const FIRST_PARTS = 5;
const send = (message: FromSearch) => self.postMessage(message);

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
let sqlite3: ReturnType<typeof sqlite3InitModule> | undefined;
async function database(): Promise<Database> {
  sqlite3 ??= sqlite3InitModule();
  const sqlite = await sqlite3;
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
async function unpack(data: BlobPart): Promise<string> {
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

// One list that is on. Its first parts load by themselves.
type Open = Listed & { store: Store; wanted: number; loading: boolean; given?: (data: Uint8Array<ArrayBuffer> | undefined) => void };
const shelves = new Shelves();
let open: Open[] = [];

function progress({ key, store }: Open, loading: boolean) {
  const { ready, complete, parts, manifest } = store;
  const rest = loading || complete ? undefined : manifest.parts.slice(parts).reduce((n, p) => n + p.bytes, 0);
  send({ event: 'progress', list: key, ready, complete, rest });
}
async function nextPart(list: Open, part: Part) {
  if (list.base) return fetchPart(list.base, part);
  // The page has it from the community, or from where the post says it is.
  const data = await new Promise<Uint8Array<ArrayBuffer> | undefined>((resolve) => {
    list.given = resolve;
    send({ event: 'need', list: list.key, part: list.store.parts });
  });
  if (!data) throw Error('Part unavailable');
  return decodePart(await unpack(data), part.count);
}
async function load(list: Open) {
  const { store } = list;
  if (list.loading) return;
  list.loading = true;
  try {
    while (store.next && store.parts < list.wanted) {
      const books = await nextPart(list, store.next);
      if (!open.includes(list)) return;
      store.insert(books);
      progress(list, store.parts < list.wanted);
    }
  } catch {
    // The books that did arrive stay searchable, and the rest can be asked for again.
    if (store.parts) progress(list, false);
    else if (list.base) send({ event: 'broken', list: list.key });
  }
  list.loading = false;
}
async function arrange(lists: Listed[]) {
  const before = open;
  const next: Open[] = [];
  for (const list of lists) {
    if (!list.on) continue;
    const same = before.find((o) => o.key === list.key && o.manifest === list.manifest);
    try {
      next.push(same ?? { ...list, store: new Store(await database(), list.manifest), wanted: FIRST_PARTS, loading: false });
    } catch {
      send({ event: 'broken', list: list.key });
    }
  }
  open = next;
  shelves.arrange(open);
  for (const old of before) if (!open.includes(old)) old.store.close();
  for (const list of open) void load(list);
}

// One change after the other: opening a database takes a moment.
let last = Promise.resolve();
self.addEventListener('message', ({ data }: MessageEvent<ToSearch>) => {
  if ('lists' in data) last = last.then(() => arrange(data.lists));
  else if ('insert' in data) open.find((o) => o.key === data.insert && o.store.parts === data.part)?.given?.(data.data);
  else if ('again' in data)
    for (const list of open) {
      if (data.again === 'rest') list.wanted = Infinity;
      void load(list);
    }
  else void Promise.resolve(respond(shelves, searching, data)).then(send);
});
