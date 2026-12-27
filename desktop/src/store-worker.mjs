// SQLite is synchronous, so it runs in its own thread. Parts are added between
// searches: the most used books can be found while the rest are still loading.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';
import { Store } from './store.mjs';

const { file, folder } = workerData;
const store = new Store(file, readFileSync(join(folder, 'manifest.json'), 'utf8'));
const groups = ['language', 'period', 'author'];
let asked = Date.now();
const progress = () =>
  parentPort.postMessage({ event: 'progress', ready: store.ready, complete: store.complete });

function load() {
  if (store.complete) {
    // Totals for the filters take about a second and are then kept. Count them
    // one group at a time, and only while nobody is searching.
    const quiet = Date.now() - asked > 3000;
    if (quiet) store.facet(groups.shift(), {});
    if (groups.length) setTimeout(load, 500);
    return;
  }
  store.add(readFileSync(join(folder, store.manifest.parts[store.parts].sha256 + '.json.gz')));
  progress();
  setTimeout(load, 10);
}

parentPort.on('message', ({ id, method, args }) => {
  if (method === 'close') {
    store.close();
    process.exit(0);
  }
  asked = Date.now();
  try {
    if (!['search', 'facet', 'get'].includes(method)) throw Error('Unknown method');
    parentPort.postMessage({ id, result: store[method](...args) });
  } catch {
    parentPort.postMessage({ id, failed: true });
  }
});
progress();
load();
