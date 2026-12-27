// Every invocation signs at most one portable publication. There is no key file.
import { createHash } from 'node:crypto';
import { of as cidOf } from 'typestub-ipfs-only-hash';
import { encodeRecord } from '../protocol/encode.ts';
import { input, offlineNode } from '../protocol/publish.ts';
import { verifyPublisherRecord } from '../protocol/records.ts';

type Header = { sequence: number };

async function sign(header: Header) {
  const pkc = await offlineNode();
  try {
    const signer = await pkc.createSigner();
    const comment = await pkc.createComment({
      signer,
      communityPublicKey: signer.address,
      title: 'People’s Archive ' + header.sequence,
      content: JSON.stringify(header),
    });
    // ModelSwarm's portable top-level form. Community acceptance is a separate operation.
    return encodeRecord({ ...comment.raw.pubsubMessageToPublish, depth: 0 });
  } finally {
    await pkc.destroy();
  }
}

async function check(raw: string) {
  const address = (JSON.parse(raw) as { communityPublicKey: string }).communityPublicKey;
  const cid = await cidOf(raw);
  const { content } = await verifyPublisherRecord(raw, cid, address);
  const digest = createHash('sha256').update(raw).digest('hex');
  return { address, cid, digest, header: JSON.parse(content) as Header };
}

if (process.argv[2] === 'sign') {
  const raw = await sign(input<Header>());
  process.stdout.write(JSON.stringify({ raw, ...(await check(raw)) }));
} else if (process.argv[2] === 'verify') {
  process.stdout.write(JSON.stringify(await Promise.all(input<string[]>().map(check))));
} else {
  throw new Error('Expected sign or verify');
}
