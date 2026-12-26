// Publish a few notes from disposable readers, so a trial has real signed posts to find.
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const { rpc, communityPublicKey } = JSON.parse(readFileSync(0, 'utf8'));
assert.match(rpc, /^ws:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{48}$/);
const ebook = 'https://www.gutenberg.org/ebooks/';
const threads = [
  {
    title: 'Which text of Frankenstein is this?',
    content: `This is the 1818 text, the one Mary Shelley first published. ${ebook}41445`,
    reply: `The 1831 text is the revised one, with her own introduction about how the story began. ${ebook}42324`,
  },
  { title: 'A Christmas Carol, first published in December 1843', content: ebook + 46 },
];
const sdk = createRequire(resolve(process.env.PKC_ROOT ?? '../gitcommons', 'package.json'));
const { default: PKC } = sdk('@pkcprotocol/pkc-js');
const node = await PKC({ pkcRpcClientsOptions: [rpc], noData: true });
node.on('error', (e) => console.error(e.code || e.name));
let readers = 0;
async function publish(fields) {
  const author = { displayName: 'Trial reader ' + ++readers };
  const post = await node.createComment({
    signer: await node.createSigner(),
    author,
    communityPublicKey,
    ...fields,
  });
  try {
    const accepted = once(post, 'challengeverification', { signal: AbortSignal.timeout(24000) });
    accepted.catch(() => {});
    await post.publish();
    const [result] = await accepted;
    assert.equal(result.challengeSuccess, true);
    assert.ok(post.cid);
    return post.cid;
  } finally {
    await post.stop();
  }
}
try {
  for (const { reply, ...post } of threads) {
    const cid = await publish(post);
    if (reply) await publish({ parentCid: cid, postCid: cid, content: reply });
  }
} finally {
  await node.destroy();
}
