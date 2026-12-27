// The Bitsocial client, in a thread of its own. It starts when someone looks
// for an indexer or follows one, and stops when nothing has used it for a while.
import { parentPort, workerData } from 'node:worker_threads';
import { respond } from '../../catalogue/thread.ts';
import type { Question } from '../../catalogue/thread.ts';
import { Network, reading } from '../../indexers/network.ts';
import type { Connections } from '../../src/lib/network.ts';

const network = new Network(workerData as Connections);
parentPort?.on('message', (question: Question | 'close') => {
  if (question === 'close') void network.close().finally(() => process.exit(0));
  else void Promise.resolve(respond(network, reading, question)).then((answer) => parentPort?.postMessage(answer));
});
