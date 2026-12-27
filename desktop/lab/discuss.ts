// Publish a few notes from disposable readers, so a trial has real signed posts to find.
import { connect, input, publish } from '../../protocol/publish.ts';

const { rpc, communityPublicKey } = input<{ rpc: string; communityPublicKey: string }>();
const ebook = 'https://www.gutenberg.org/ebooks/';
const threads: { title: string; content: string; reply?: string }[] = [
  {
    title: 'Which text of Frankenstein is this?',
    content: `This is the 1818 text, the one Mary Shelley first published. ${ebook}41445`,
    reply: `The 1831 text is the revised one, with her own introduction about how the story began. ${ebook}42324`,
  },
  { title: 'A Christmas Carol, first published in December 1843', content: ebook + 46 },
];
const node = await connect(rpc);
let readers = 0;
async function write(fields: { content: string; title?: string; parentCid?: string; postCid?: string }) {
  const author = { displayName: 'Trial reader ' + ++readers };
  const post = await node.createComment({ signer: await node.createSigner(), author, communityPublicKey, ...fields });
  try {
    return await publish(post);
  } finally {
    await post.stop();
  }
}
try {
  for (const { reply, ...post } of threads) {
    const cid = await write(post);
    if (reply) await write({ parentCid: cid, postCid: cid, content: reply });
  }
} finally {
  await node.destroy();
}
