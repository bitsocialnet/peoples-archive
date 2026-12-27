// Hosts profiles, in a thread of its own. It starts when the reader has a
// profile or follows one, and not before.
import { parentPort, workerData } from 'node:worker_threads';
import { respond } from '../../catalogue/thread.ts';
import type { Question } from '../../catalogue/thread.ts';
import { Host, hosting } from '../../profiles/host.ts';
import type { Setup } from '../../profiles/host.ts';

const host = new Host(workerData as Setup, (told) => parentPort?.postMessage(told));
parentPort?.on('message', (question: Question | 'close') => {
  if (question === 'close') void host.close().finally(() => process.exit(0));
  else void Promise.resolve(respond(host, hosting, question)).then((answer) => parentPort?.postMessage(answer));
});
