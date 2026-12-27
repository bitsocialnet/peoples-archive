// An independent editor brings one retained reply into a new private community.
// No lookup of the original group or parent. This script uses stock pkc-js only.
import assert from 'node:assert/strict';
import { connect, input, publish, update } from '../protocol/publish.ts';
import type { Node } from '../protocol/publish.ts';

type Crosspost = NonNullable<Extract<Parameters<Node['createComment']>[0], { signer: unknown; crosspost?: unknown }>['crosspost']>;
const { rpc, communityPublicKey, crosspost, title } = input<{ rpc: string; communityPublicKey: string; crosspost: Crosspost; title: string }>();
assert.equal(crosspost.comment.depth, 1);
assert.notEqual(crosspost.comment.communityPublicKey, communityPublicKey);
const node = await connect(rpc);
try {
  const signer = await node.createSigner();
  const post = await node.createComment({ signer, communityPublicKey, title, crosspost });
  try {
    const cid = await publish(post);
    // Let publication complete on the receiving host before shutting down the publisher.
    const observed = await node.createComment({ cid });
    try {
      await update(observed, 'no update in the new community');
      assert.deepEqual(observed.raw.comment?.crosspost, crosspost);
    } finally {
      await observed.stop();
    }
    process.stdout.write(cid);
  } finally {
    await post.stop();
  }
} finally {
  await node.destroy();
}
