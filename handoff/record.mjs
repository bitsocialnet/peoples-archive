// Every invocation signs at most one portable publication. There is no key file.
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const model = process.env.MODELSWARM_ROOT ?? '../modelswarm';
const fromModel = (file) => import(pathToFileURL(resolve(model, file)));
const sdk = createRequire(resolve(process.env.PKC_ROOT ?? '../gitcommons', 'package.json'));
const { of: cidOf } = createRequire(resolve(model, 'package.json'))('typestub-ipfs-only-hash');
const { encodeRecord } = await fromModel('cli/src/modelswarm/bridge/protocol.mjs');
const { verifyPublisherRecord } = await fromModel('src/lib/discussion-client-protocol.ts');
const input = JSON.parse(readFileSync(0, 'utf8'));

async function sign(header) {
  const { default: PKC } = sdk('@pkcprotocol/pkc-js');
  const pkc = await PKC({
    noData: true, ipfsGatewayUrls: [], kuboRpcClientsOptions: [], pubsubKuboRpcClientsOptions: [],
    httpRoutersOptions: [], nameResolvers: [], resolveAuthorNames: false,
  });
  try {
    const signer = await pkc.createSigner();
    const comment = await pkc.createComment({
      signer, communityPublicKey: signer.address,
      title: 'People’s Archive ' + header.sequence,
      content: JSON.stringify(header),
    });
    // ModelSwarm's portable top-level form. Community acceptance is a separate operation.
    return encodeRecord({ ...comment.raw.pubsubMessageToPublish, depth: 0 });
  } finally {
    await pkc.destroy();
  }
}

async function check(raw) {
  const address = JSON.parse(raw).communityPublicKey;
  const cid = await cidOf(raw);
  const { content } = await verifyPublisherRecord(raw, cid, address);
  const digest = createHash('sha256').update(raw).digest('hex');
  return { address, cid, digest, header: JSON.parse(content) };
}

if (process.argv[2] === 'sign') {
  const raw = await sign(input);
  process.stdout.write(JSON.stringify({ raw, ...await check(raw) }));
} else if (process.argv[2] === 'verify') {
  process.stdout.write(JSON.stringify(await Promise.all(input.map(check))));
} else {
  throw new Error('Expected sign or verify');
}
