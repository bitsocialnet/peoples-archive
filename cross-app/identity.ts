// An interoperability check using a fresh local test identity. No credentials, account service or disk key.
import assert from 'node:assert/strict';
import { offlineNode } from '../protocol/publish.ts';
import { addressForKey } from '../protocol/records.ts';

// The clients under test are separate checkouts, so only the functions compared here are described.
type Restore = (key: string) => Promise<{ publicKey: string; key: CryptoKey }>;
type Identity = { address: string; publicKey: string; pair: CryptoKeyPair };
const client = (file: string) => import(new URL(file, import.meta.url).href) as Promise<unknown>;
const signers = await Promise.all(
  ['../local/cross/seedit/src/lib/bsip26.ts', '../local/cross/bitsocial-forum/src/lib/bsip26.ts', '../../gitcommons/src/accounts/bsip26.ts'].map(
    async (file) => ((await client(file)) as { importAccountSigner: Restore }).importAccountSigner,
  ),
);
const { identity, newAccountKey } = (await client('../../infinipedia/src/lib/accounts/identity.ts')) as {
  identity: (key: string) => Promise<Identity>;
  newAccountKey: () => string;
};

const pkc = await offlineNode();
try {
  const key = newAccountKey().replace(/=+$/, '');
  const profile = await identity(key);
  const local = await pkc.createSigner({ privateKey: key, type: 'ed25519' });
  assert.equal(addressForKey(key), profile.address);
  assert.equal(local.address, profile.address);
  const message = new TextEncoder().encode('Local test of a reading group citation. No publication.');
  for (const restore of signers) {
    const signer = await restore(key);
    assert.equal(signer.publicKey, Buffer.from(profile.publicKey, 'base64url').toString('base64').replace(/=+$/, ''));
    const proof = await crypto.subtle.sign('Ed25519', signer.key, message);
    assert.ok(await crypto.subtle.verify('Ed25519', profile.pair.publicKey, proof, message));
  }
  assert.notEqual((await identity(newAccountKey())).address, profile.address);
  console.log('PASS  same public key in Seedit, Forum, GitCommons and Infinipedia. Same address in Infinipedia, ModelSwarm and pkc-js.');
} finally {
  await pkc.destroy();
}
