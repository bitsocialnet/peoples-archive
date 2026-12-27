// Both Kubo APIs are provisioned by community.py on a fresh two-member private network.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import PKC from '@pkcprotocol/pkc-js';
import { of as cidOf } from 'typestub-ipfs-only-hash';
import type { Publication } from '../protocol/publish.ts';
import { publish } from '../protocol/publish.ts';
import { verifyDiscussionThread, verifyPublisherRecord } from '../protocol/records.ts';

const [mode, api, folder, input] = process.argv.slice(2);
assert.match(api, /^http:\/\/127\.0\.0\.1:[0-9]+\/api\/v0$/);
const pkc = await PKC({
  dataPath: folder,
  kuboRpcClientsOptions: [api],
  pubsubKuboRpcClientsOptions: [api],
  nameResolvers: [],
  resolveAuthorNames: false,
  httpRoutersOptions: [],
  ipfsGatewayUrls: [],
  publishInterval: 1000,
  updateInterval: 500,
});
type Comment = NonNullable<Publication['raw']['comment']>;
const brief = (e: Error & { code?: string }) => console.error(mode, e.code ?? e.name, e.message.slice(0, 170));
pkc.on('error', brief);
const resources: { stop: () => Promise<unknown> }[] = [];
async function until<T>(test: () => T | Promise<T>, what: string): Promise<NonNullable<T>> {
  for (let i = 0; i < 160; i++) {
    const result = await test();
    if (result) return result;
    await delay(200);
  }
  throw Error('Timed out waiting for ' + what);
}

async function serve() {
  const local = await pkc.createCommunity({});
  assert.ok('start' in local, 'expected a community of our own');
  resources.push(local);
  local.on('error', brief);
  await local.edit({ settings: { challenges: [] } });
  await local.start();
  await until(() => local.updatedAt, 'initial IPNS publication');
  const signer = await pkc.createSigner();
  const comment = JSON.parse(readFileSync(input, 'utf8')) as Comment & { communityPublicKey: string };
  const cid = await cidOf(JSON.stringify(comment));
  await verifyPublisherRecord(JSON.stringify(comment), cid, comment.communityPublicKey);
  const post = await pkc.createComment({
    signer,
    communityPublicKey: local.publicKey,
    crosspost: { cid, comment },
  });
  resources.unshift(post);
  post.on('error', brief);
  console.error('PKC accepted crosspost', await publish(post, 30000));
  await until(() => Object.keys(local.posts.pageCids ?? {}).length || Object.values(local.posts.pages ?? {}).some((p) => p?.comments?.length), 'first public post');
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
  const { crosspost } = JSON.parse(raw) as { crosspost: { cid: string; comment: { communityPublicKey: string } } };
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
  brief(error as Error);
  process.exitCode = 1;
} finally {
  for (const resource of resources) await resource.stop();
  await pkc.destroy();
}
