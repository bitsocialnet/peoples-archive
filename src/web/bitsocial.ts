// The Bitsocial client, in a thread of its own. It loads when someone looks for
// an indexer or follows one. Until then the web app never contacts Bitsocial.
import './window.ts';
import { respond } from '../../catalogue/thread.ts';
import type { Question } from '../../catalogue/thread.ts';
import { Network, reading } from '../../indexers/network.ts';
import type { Connections } from '../lib/network.ts';

let network: Network | undefined;
self.addEventListener('message', ({ data }: MessageEvent<Question | { open: Connections }>) => {
  if ('open' in data) network = new Network(data.open);
  else if (network) void Promise.resolve(respond(network, reading, data)).then((answer) => self.postMessage(answer));
});
