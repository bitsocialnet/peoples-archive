// An independent editor brings one retained reply into a new private community.
// No lookup of the original group or parent. This script uses stock pkc-js only.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const { rpc, communityPublicKey, crosspost, title } = JSON.parse(readFileSync(0, 'utf8'));
assert.match(rpc, /^ws:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{48}$/);
assert.equal(crosspost.comment.depth, 1);
assert.notEqual(crosspost.comment.communityPublicKey, communityPublicKey);
const sdk = createRequire(resolve(process.env.PKC_ROOT ?? '../gitcommons', 'package.json'));
const { default: PKC } = sdk('@pkcprotocol/pkc-js');
const node = await PKC({ pkcRpcClientsOptions: [rpc], noData: true });
node.on('error', (error) => console.error(error.code || error.name));
try {
  const signer = await node.createSigner();
  const post = await node.createComment({ signer, communityPublicKey, title, crosspost });
  try {
    const accepted = once(post, 'challengeverification', { signal: AbortSignal.timeout(24000) });
    accepted.catch(() => {});
    await post.publish();
    const [result] = await accepted;
    assert.equal(result.challengeSuccess, true);
    assert.ok(post.cid);
    // Let publication complete on the receiving host before shutting down the publisher.
    const observed = await node.createComment({ cid: post.cid });
    observed.on('error', (error) => console.error(error.code || error.name));
    try {
      await observed.update();
      for (let i = 0; i < 80 && !observed.updatedAt; i++) await delay(150);
      assert.ok(observed.updatedAt, 'no update in the new community');
      assert.deepEqual(observed.raw.comment.crosspost, crosspost);
    } finally {
      await observed.stop();
    }
    process.stdout.write(post.cid);
  } finally {
    await post.stop();
  }
} finally {
  await node.destroy();
}
