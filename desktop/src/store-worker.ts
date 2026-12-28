// The thread that holds the reader's lists. Parts are added between searches:
// the most used books can be found while the rest are still loading.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';
import { FileStore } from '../../catalogue/file-store.ts';
import { Shelves } from '../../catalogue/shelves.ts';
import { facetNames } from '../../catalogue/store.ts';
import { respond, searching } from '../../catalogue/thread.ts';
import type { FromSearch, Listed, ToSearch } from '../../catalogue/thread.ts';

type Open = Listed & { store: FileStore; groups: (typeof facetNames)[number][]; waiting: boolean };
const { home } = workerData as { home: string };
mkdirSync(home, { recursive: true, mode: 0o700 });
const shelves = new Shelves();
let open: Open[] = [];
let asked = Date.now();
let timer: NodeJS.Timeout | undefined;
const post = (message: FromSearch) => parentPort?.postMessage(message);
const progress = ({ key, store }: Open) => post({ event: 'progress', list: key, ready: store.ready, kinds: store.tally, complete: store.complete });
const nameOf = ({ key, manifest }: Listed) => createHash('sha256').update(`${key}\n${manifest}`).digest('hex').slice(0, 16) + '.sqlite';
const remove = (name: string) => {
  for (const end of ['', '-wal', '-shm']) rmSync(join(home, name + end), { force: true });
};

// Each file is only a cache of one list, so one that will not open is made again.
function openStore(list: Listed): FileStore {
  const name = nameOf(list);
  const file = join(home, name);
  try {
    return new FileStore(file, list.manifest);
  } catch (error) {
    if (!existsSync(file)) throw error;
    remove(name);
    return new FileStore(file, list.manifest);
  }
}
function arrange(lists: Listed[]) {
  const before = open;
  open = lists.flatMap((list): Open[] => {
    if (!list.on) return [];
    const same = before.find((o) => o.key === list.key && o.manifest === list.manifest);
    if (same) return [same];
    try {
      return [{ ...list, store: openStore(list), groups: [...facetNames], waiting: false }];
    } catch {
      post({ event: 'broken', list: list.key });
      return [];
    }
  });
  shelves.arrange(open);
  for (const old of before) if (!open.includes(old)) old.store.close();
  // A list that is turned off keeps its file. One that is gone does not.
  const names = lists.map(nameOf);
  for (const file of readdirSync(home)) {
    const name = /^([a-f0-9]{16}\.sqlite)(?:-wal|-shm)?$/.exec(file)?.[1];
    if (name && !names.includes(name)) rmSync(join(home, file), { force: true });
  }
  open.forEach(progress);
  clearTimeout(timer);
  load();
}

// One part at a time, first list first.
function load() {
  const list = open.find(({ store, waiting }) => !store.complete && !waiting);
  if (!list) {
    // Totals for the filters take about a second and are then kept. Count them
    // one group at a time, and only while nobody is searching.
    const next = open.find(({ store, groups }) => store.complete && groups.length);
    if (!next) return;
    if (Date.now() - asked > 3000) next.store.facet(next.groups.shift() ?? 'format', {});
    timer = setTimeout(load, 500);
    return;
  }
  const { base, store, key } = list;
  if (base && store.next) {
    try {
      store.add(readFileSync(join(base, store.next.sha256 + '.json.gz')));
      progress(list);
    } catch {
      list.waiting = true;
      if (!store.parts) post({ event: 'broken', list: key });
    }
  } else {
    list.waiting = true;
    post({ event: 'need', list: key, part: store.parts });
  }
  timer = setTimeout(load, 10);
}
function insert(key: string, part: number, data?: Uint8Array) {
  const list = open.find((o) => o.key === key);
  if (!list || !list.waiting || list.store.parts !== part) return;
  // Without the data, the list waits for the next check.
  if (!data) return;
  try {
    list.store.add(data);
  } catch {
    return;
  }
  list.waiting = false;
  progress(list);
  clearTimeout(timer);
  timer = setTimeout(load, 10);
}

parentPort?.on('message', (request: ToSearch | 'close') => {
  if (request === 'close') {
    for (const { store } of open) store.close();
    process.exit(0);
  }
  if ('lists' in request) arrange(request.lists);
  else if ('insert' in request) insert(request.insert, request.part, request.data);
  else if ('again' in request) {
    for (const list of open) list.waiting = false;
    clearTimeout(timer);
    load();
  } else {
    asked = Date.now();
    void Promise.resolve(respond(shelves, searching, request)).then(post);
  }
});
