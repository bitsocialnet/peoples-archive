// Host a disposable community, or give one client its own private PKC node.
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';

const sdk = createRequire(resolve(process.env.PKC_ROOT ?? '../gitcommons', 'package.json'));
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
const note = (e) => console.error(mode, e.code || e.name);
const serve = async (label) => {
  const { default: PKC } = sdk('@pkcprotocol/pkc-js');
  const pkc = await PKC(pkcOptions);
  pkc.on('error', note);
  const community = await pkc.createCommunity({});
  community.on('error', note);
  try {
    const features = policy === 'per-post' ? { pseudonymityMode: 'per-post' } : {};
    await community.edit({ title: label, features, settings: { challenges: [] } });
    await community.start();
    for (let i = 0; !community.updatedAt && i < 120; i++) await delay(200);
    assert.ok(community.updatedAt, 'empty community not published');
    const key = community.publicKey;
    console.log(JSON.stringify({ key }));
    await once(process.stdin, 'data');
  } finally {
    await community.stop();
    await pkc.destroy();
  }
};
const provide = async () => {
  const { default: rpc } = sdk('@pkcprotocol/pkc-js/rpc');
  const authKey = randomBytes(24).toString('hex');
  const server = await rpc.PKCWsServer({
    pkcOptions,
    port: 0,
    listenAddress: '127.0.0.1',
    authKey,
    requireAuthKey: true,
    allowPrivateKeyExport: false,
  });
  server.on('error', note);
  server.pkc.on('error', note);
  try {
    const http = server._httpServer;
    if (!http.listening) await once(http, 'listening');
    const { address, port } = http.address();
    assert.equal(address, '127.0.0.1');
    console.log(JSON.stringify({ rpc: 'ws://' + address + ':' + port + '/' + authKey }));
    await once(process.stdin, 'data');
  } finally {
    await server.destroy();
    if (!server.pkc.destroyed) await server.pkc.destroy();
  }
};
if (mode === 'community') await serve(title);
else if (mode === 'node') await provide();
else throw Error('Expected community or node');
