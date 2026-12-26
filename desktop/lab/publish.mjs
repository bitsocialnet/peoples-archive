// Run once per publisher against that publisher’s own isolated PKC node.
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { verifyHubPost } from '../../../modelswarm/src/lib/discussion-client-protocol.ts';

const { rpc, communityPublicKey, head } = JSON.parse(readFileSync(0, 'utf8'));
assert.match(rpc, /^ws:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{48}$/);
const sdk = createRequire(resolve(process.env.PKC_ROOT ?? '../gitcommons', 'package.json'));
const { default: PKC } = sdk('@pkcprotocol/pkc-js');
const node = await PKC({ pkcRpcClientsOptions: [rpc], noData: true });
const onError = (e) => console.error(e.code || e.name);
node.on('error', onError);
try {
  const post = await node.createComment({
    signer: await node.createSigner(),
    communityPublicKey,
    title: head.name + ' · Catalogue ' + head.revision,
    content: JSON.stringify(head),
  });
  try {
    const accepted = once(post, 'challengeverification', { signal: AbortSignal.timeout(24000) });
    accepted.catch(() => {});
    await post.publish();
    const [result] = await accepted;
    assert.equal(result.challengeSuccess, true);
    assert.ok(post.cid);
    const observed = await node.createComment({ cid: post.cid });
    observed.on('error', onError);
    try {
      await observed.update();
      for (let i = 0; i < 80 && !observed.updatedAt; i++) await delay(150);
      assert.ok(observed.updatedAt, 'no update in directory');
      const raw = (await node.fetchCid({ cid: post.cid })).content;
      const verified = await verifyHubPost(raw, post.cid, communityPublicKey);
      assert.deepEqual(JSON.parse(verified.text), head);
      process.stdout.write(JSON.stringify({ post: post.cid, author: verified.author }));
    } finally {
      await observed.stop();
    }
  } finally {
    await post.stop();
  }
} finally {
  await node.destroy();
}
