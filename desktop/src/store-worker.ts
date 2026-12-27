// The thread that holds the built-in catalogue. Parts are added between searches:
// the most used books can be found while the rest are still loading.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';
import { FileStore } from '../../catalogue/file-store.ts';
import { facetNames } from '../../catalogue/store.ts';
import { respond } from '../../catalogue/thread.ts';
import type { Answer, Progress, Question } from '../../catalogue/thread.ts';

const { file, folder } = workerData as { file: string; folder: string };
const store = new FileStore(file, readFileSync(join(folder, 'manifest.json'), 'utf8'));
const groups = [...facetNames];
let asked = Date.now();
const post = (answer: Answer | Progress) => parentPort?.postMessage(answer);
const progress = () => post({ event: 'progress', ready: store.ready, complete: store.complete });

function load() {
  const { next } = store;
  if (!next) {
    // Totals for the filters take about a second and are then kept. Count them
    // one group at a time, and only while nobody is searching.
    const quiet = Date.now() - asked > 3000;
    const group = quiet ? groups.shift() : undefined;
    if (group) store.facet(group, {});
    if (groups.length) setTimeout(load, 500);
    return;
  }
  store.add(readFileSync(join(folder, next.sha256 + '.json.gz')));
  progress();
  setTimeout(load, 10);
}

parentPort?.on('message', (request: Question | 'close') => {
  if (request === 'close') {
    store.close();
    process.exit(0);
  }
  asked = Date.now();
  post(respond(store, request));
});
progress();
load();
