// Run once per publisher against that publisher’s own isolated PKC node.
import assert from 'node:assert/strict';
import { complain, connect, input, publish, update } from '../../protocol/publish.ts';
import { verifyHubPost } from '../../protocol/records.ts';

type Request = { rpc: string; communityPublicKey: string; head: { name: string; revision: number } };
const { rpc, communityPublicKey, head } = input<Request>();
const node = await connect(rpc);
try {
  const post = await node.createComment({
    signer: await node.createSigner(),
    communityPublicKey,
    title: head.name + ' · Catalogue ' + head.revision,
    content: JSON.stringify(head),
  });
  try {
    const cid = await publish(post);
    const observed = await node.createComment({ cid });
    observed.on('error', complain);
    try {
      await update(observed, 'no update in directory');
      const raw = (await node.fetchCid({ cid })).content;
      const { author, text } = await verifyHubPost(raw, cid, communityPublicKey);
      assert.deepEqual(JSON.parse(text ?? ''), head);
      process.stdout.write(JSON.stringify({ post: cid, author }));
    } finally {
      await observed.stop();
    }
  } finally {
    await post.stop();
  }
} finally {
  await node.destroy();
}
