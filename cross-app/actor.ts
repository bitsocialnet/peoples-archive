// Host a disposable community, or give one client its own private PKC node.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import PKC from '@pkcprotocol/pkc-js';
import rpc from '@pkcprotocol/pkc-js/rpc';
import { complain, update } from '../protocol/publish.ts';

const [mode, api, dataPath, title, policy] = process.argv.slice(2);
assert.match(api, /^http:\/\/127\.0\.0\.1:\d+\/api\/v0$/);
const pkcOptions = {
  dataPath,
  kuboRpcClientsOptions: [api],
  pubsubKuboRpcClientsOptions: [api],
  nameResolvers: [],
  resolveAuthorNames: false,
  httpRoutersOptions: [],
  ipfsGatewayUrls: [],
  publishInterval: 1000,
  updateInterval: 500,
};
async function serve() {
  const pkc = await PKC(pkcOptions);
  pkc.on('error', complain);
  const community = await pkc.createCommunity({});
  community.on('error', complain);
  assert.ok('start' in community, 'expected a community of our own');
  try {
    const features = policy === 'per-post' ? { pseudonymityMode: 'per-post' as const } : {};
    await community.edit({
      rules: ['Old books only.'],
      title,
      features,
      settings: { challenges: policy === 'question' ? [{ name: 'question', options: { question: 'Who keeps the books?', answer: 'readers' } }] : [] },
    });
    await community.start();
    await update(
      {
        on: () => {},
        update: async () => {},
        get updatedAt() {
          return community.updatedAt;
        },
      },
      'empty community not published',
    );
    console.log(JSON.stringify({ key: community.publicKey }));
    await once(process.stdin, 'data');
  } finally {
    await community.stop();
    await pkc.destroy();
  }
}
async function provide() {
  const authKey = randomBytes(24).toString('hex');
  const server = await rpc.PKCWsServer({ pkcOptions, port: 0, listenAddress: '127.0.0.1', authKey, requireAuthKey: true, allowPrivateKeyExport: false });
  server.on('error', complain);
  server.pkc.on('error', complain);
  try {
    // pkc-js does not say which port it was given.
    const http = (server as unknown as { _httpServer: Server })._httpServer;
    if (!http.listening) await once(http, 'listening');
    const { address, port } = http.address() as AddressInfo;
    assert.equal(address, '127.0.0.1');
    console.log(JSON.stringify({ rpc: 'ws://' + address + ':' + port + '/' + authKey }));
    await once(process.stdin, 'data');
  } finally {
    await server.destroy();
    if (!server.pkc.destroyed) await server.pkc.destroy();
  }
}
if (mode === 'community') await serve();
else if (mode === 'node') await provide();
else throw Error('Expected community or node');
