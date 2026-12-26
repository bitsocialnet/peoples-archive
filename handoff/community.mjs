// Both Kubo APIs are provisioned by community.py on a fresh two-member private network.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const [mode, api, folder, input] = process.argv.slice(2);
assert.match(api, /^http:\/\/127\.0\.0\.1:[0-9]+\/api\/v0$/);
const model = process.env.MODELSWARM_ROOT ?? '../modelswarm';
const { default: PKC } = createRequire(resolve(process.env.PKC_ROOT ?? '../gitcommons', 'package.json'))('@pkcprotocol/pkc-js');
const { of: cidOf } = createRequire(resolve(model, 'package.json'))('typestub-ipfs-only-hash');
const { verifyPublisherRecord, verifyDiscussionThread } = await import(
  pathToFileURL(resolve(model, 'src/lib/discussion-client-protocol.ts'))
);
const pkc = await PKC({
  dataPath: folder, kuboRpcClientsOptions: [api], pubsubKuboRpcClientsOptions: [api],
  nameResolvers: [], resolveAuthorNames: false, httpRoutersOptions: [], ipfsGatewayUrls: [],
  publishInterval: 1000, updateInterval: 500,
});
const brief = e => console.error(mode, e.code || e.name, String(e.message).slice(0, 170));
pkc.on('error', brief);
const resources = [];
async function until(test, what) {
  for (let i = 0; i < 160; i++) {
    const result = await test();
    if (result) return result;
    await delay(200);
  }
  throw Error('Timed out waiting for ' + what);
}

async function serve() {
  const local = await pkc.createCommunity({});
  resources.push(local);
  local.on('error', brief);
  await local.edit({ settings: { challenges: [] } });
  await local.start();
  await until(() => local.updatedAt, 'initial IPNS publication');
  const signer = await pkc.createSigner();
  const comment = JSON.parse(readFileSync(input, 'utf8'));
  const cid = await cidOf(JSON.stringify(comment));
  await verifyPublisherRecord(JSON.stringify(comment), cid, comment.communityPublicKey);
  const post = await pkc.createComment({
    signer, communityPublicKey: local.publicKey, crosspost: { cid, comment },
  });
  resources.unshift(post);
  post.on('error', brief);
  const accepted = once(post, 'challengeverification', { signal: AbortSignal.timeout(30000) });
  accepted.catch(() => {});
  await post.publish();
  const [verification] = await accepted;
  assert.equal(verification.challengeSuccess, true);
  assert.ok(post.cid);
  console.error('PKC accepted crosspost', post.cid);
  await until(() => Object.keys(local.posts.pageCids ?? {}).length ||
    Object.values(local.posts.pages ?? {}).some(p => p.comments?.length), 'first public post');
  console.log(local.publicKey);
  await once(process.stdin, 'data');
}

async function discover() {
  // The only hint supplied to this process is a community public key.
  const remote = await pkc.createCommunity({ publicKey: input });
  resources.push(remote);
  remote.on('error', brief);
  await remote.update();
  const entry = await until(async () => {
    const page = remote.posts?.pages?.new ?? remote.posts?.pages?.hot;
    if (page?.comments?.length) return page.comments[0];
    const cid = remote.posts?.pageCids?.new;
    if (cid) return (await remote.posts.getPage({ cid })).comments[0];
  }, 'a post in the independently fetched community feed');
  const { content: raw } = await pkc.fetchCid({ cid: entry.cid });
  const { crosspost } = JSON.parse(raw);
  const publisher = crosspost.comment.communityPublicKey;
  await verifyDiscussionThread(raw, { community: input, postCid: entry.cid, releaseCid: crosspost.cid, publisher });
  const record = JSON.stringify(crosspost.comment);
  await verifyPublisherRecord(record, crosspost.cid, publisher);
  process.stdout.write(record);
}

try {
  if (mode === 'serve') await serve();
  else if (mode === 'discover') await discover();
  else throw Error('Choose serve or discover');
} catch (error) {
  brief(error);
  process.exitCode = 1;
} finally {
  for (const resource of resources) await resource.stop();
  await pkc.destroy();
}
