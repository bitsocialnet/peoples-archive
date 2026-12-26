// An interoperability check using a fresh local test identity. No credentials, account service or disk key.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { importAccountSigner as seedit } from '../local/cross/seedit/src/lib/bsip26.ts';
import { importAccountSigner as forum } from '../local/cross/bitsocial-forum/src/lib/bsip26.ts';
import { importAccountSigner as gitcommons } from '../../gitcommons/src/accounts/bsip26.ts';
import { identity, newAccountKey } from '../../infinipedia/src/lib/accounts/identity.ts';
import { addressForKey } from '../../modelswarm/src/lib/discussion-client-protocol.ts';

const sdk = createRequire(resolve(process.env.PKC_ROOT ?? '../gitcommons', 'package.json'));
const { default: PKC } = sdk('@pkcprotocol/pkc-js');
const pkc = await PKC({
  noData: true,
  ipfsGatewayUrls: [],
  kuboRpcClientsOptions: [],
  pubsubKuboRpcClientsOptions: [],
  httpRoutersOptions: [],
  nameResolvers: [],
  resolveAuthorNames: false,
});
try {
  const key = newAccountKey().replace(/=+$/, '');
  const profile = await identity(key);
  const local = await pkc.createSigner({ privateKey: key, type: 'ed25519' });
  assert.equal(addressForKey(key), profile.address);
  assert.equal(local.address, profile.address);
  const message = new TextEncoder().encode('Local test of a reading group citation. No publication.');
  for (const restore of [seedit, forum, gitcommons]) {
    const signer = await restore(key);
    assert.equal(
      signer.publicKey,
      Buffer.from(profile.publicKey, 'base64url').toString('base64').replace(/=+$/, ''),
    );
    const proof = await crypto.subtle.sign('Ed25519', signer.key, message);
    assert.ok(await crypto.subtle.verify('Ed25519', profile.pair.publicKey, proof, message));
  }
  assert.notEqual((await identity(newAccountKey())).address, profile.address);
  console.log(
    'PASS  same public key in Seedit, Forum, GitCommons and Infinipedia. Same address in Infinipedia, ModelSwarm and pkc-js.',
  );
} finally {
  await pkc.destroy();
}
