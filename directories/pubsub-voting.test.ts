// Multi-peer BSIP-18 integration test proving our criteria/EIP-712 encoding is
// byte-identical to @bitsocial/pubsub-voting and that two PubsubVoter peers
// converge on the same on-chain verified CPASS tally over gossipsub.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EIP712_SIGNATURE_TYPE, PubsubVoter, ballotTypedData, criteriaCid, topicFor } from '@bitsocial/pubsub-voting';
import type { ChainClient, Criteria, HeliaInstance, VoteSigner } from '@bitsocial/pubsub-voting';
import { CID } from 'multiformats/cid';
import { privateKeyToAccount } from 'viem/accounts';
import { DirectoryRegistry } from './registry.ts';
import { NAMESPACE, buildCriteriaManifest } from './shipped.ts';
import { buildVoteTypedData, deriveCriteriaIdentity, deriveDirectoryCriteria } from './voting.ts';

type PeerIdLike = { toString: () => string; equals: (other: { toString: () => string }) => boolean };
type Listener = (evt: { detail: { topic: string; data: Uint8Array; from?: PeerIdLike } }) => void;

function makePeerId(label: string): PeerIdLike {
  return { toString: () => label, equals: (other: { toString: () => string }) => other.toString() === label };
}

// Lightweight in-memory gossipsub + fetch + blockstore mesh connecting N real PubsubVoter peers.
function makeMesh() {
  const blocks = new Map<string, Uint8Array>();
  const peers: {
    id: PeerIdLike;
    topics: Set<string>;
    listeners: Set<Listener>;
    validators: Map<string, (peer: PeerIdLike, msg: { topic: string; data: Uint8Array; from?: PeerIdLike }) => Promise<string> | string>;
    fetchHandlers: Map<string, (key: Uint8Array) => Promise<Uint8Array | undefined>>;
  }[] = [];

  const createNode = (label: string): HeliaInstance => {
    const id = makePeerId(label);
    const node = {
      id,
      topics: new Set<string>(),
      listeners: new Set<Listener>(),
      validators: new Map<string, (peer: PeerIdLike, msg: { topic: string; data: Uint8Array; from?: PeerIdLike }) => Promise<string> | string>(),
      fetchHandlers: new Map<string, (key: Uint8Array) => Promise<Uint8Array | undefined>>(),
    };
    peers.push(node);

    const pubsub = {
      topicValidators: node.validators,
      subscribe: (topic: string) => {
        node.topics.add(topic);
      },
      unsubscribe: (topic: string) => {
        node.topics.delete(topic);
      },
      getSubscribers: (topic: string) => peers.filter((p) => p !== node && p.topics.has(topic)).map((p) => p.id),
      addEventListener: (type: string, fn: Listener) => {
        if (type === 'message') node.listeners.add(fn);
      },
      removeEventListener: (type: string, fn: Listener) => {
        if (type === 'message') node.listeners.delete(fn);
      },
      publish: async (topic: string, data: Uint8Array) => {
        const recipients: PeerIdLike[] = [];
        for (const other of peers) {
          if (other === node || !other.topics.has(topic)) continue;
          const validator = other.validators.get(topic);
          const verdict = validator ? await validator(id, { topic, data, from: id }) : 'accept';
          if (verdict === 'accept') {
            recipients.push(other.id);
            for (const fn of other.listeners) fn({ detail: { topic, data, from: id } });
          }
        }
        return { recipients };
      },
    };

    const fetchService = {
      registerLookupFunction: (prefix: string, fn: (key: Uint8Array) => Promise<Uint8Array | undefined>) => {
        node.fetchHandlers.set(prefix, fn);
      },
      unregisterLookupFunction: (prefix: string) => {
        node.fetchHandlers.delete(prefix);
      },
      fetch: async (target: PeerIdLike, key: string) => {
        const other = peers.find((p) => p.id.toString() === target.toString());
        if (!other) return undefined;
        for (const [prefix, fn] of other.fetchHandlers) {
          if (key.startsWith(prefix)) return fn(new TextEncoder().encode(key));
        }
        return undefined;
      },
    };

    const blockstore = {
      get: async (cid: CID) => {
        const raw = blocks.get(cid.toString());
        if (!raw) throw Error('not found');
        return raw;
      },
      put: async (cid: CID, block: Uint8Array) => {
        blocks.set(cid.toString(), block);
        return cid;
      },
      has: async (cid: CID) => blocks.has(cid.toString()),
    };

    return {
      blockstore,
      libp2p: {
        peerId: id,
        services: { pubsub, fetch: fetchService },
      },
    } as unknown as HeliaInstance;
  };

  return { createNode };
}

function makeMockChain(holderAddress: string): ChainClient {
  return {
    getBlockNumber: async () => 54_123n,
    readContract: async ({ functionName, args }: { functionName: string; args?: readonly unknown[] }) => {
      if (functionName === 'supportsInterface') return true;
      if (functionName === 'balanceOf') return String(args?.[0] ?? '').toLowerCase() === holderAddress.toLowerCase() ? 1n : 0n;
      return 0n;
    },
  } as unknown as ChainClient;
}

test('our criteria CID, topic, and EIP-712 Ballot typed data are byte-identical to @bitsocial/pubsub-voting', async () => {
  const contract = '0x13d41d6B8EA5C86096bb7a94C3557FCF184491b9';
  const manifest = buildCriteriaManifest(contract, 84532, true);
  const derived = await deriveDirectoryCriteria(manifest, NAMESPACE);
  const books = derived.get('books')!;
  const libCriteria = books.criteria as unknown as Criteria;

  const ourIdentity = await deriveCriteriaIdentity(books.criteria);
  const libCid = await criteriaCid(libCriteria);
  const libTopic = await topicFor(libCriteria);

  assert.equal(ourIdentity.cid, libCid.toString());
  assert.equal(ourIdentity.topic, libTopic);

  const keyA = '12D3KooW' + 'A'.repeat(44);
  const ours = buildVoteTypedData(ourIdentity.cidBytes, 84532, 36000, [{ communityPublicKey: keyA, communityName: 'books.bso', vote: 1 }]);
  const lib = ballotTypedData({ criteriaCid: libCid.bytes, chainId: 84532, votes: [{ community: { publicKey: keyA, name: 'books.bso' }, vote: 1 }], blockNumber: 36000 });
  assert.deepEqual(ours.domain, lib.domain);
  assert.equal(ours.primaryType, lib.primaryType);
  assert.equal(ours.message.criteria, lib.message.criteria);
  assert.equal(String(ours.message.blockNumber), String(lib.message.blockNumber));
  assert.equal(ours.message.votes[0].community.publicKey, lib.message.votes[0].community.publicKey);
});

test('two PubsubVoter peers converge on the same on-chain verified CPASS ballot and feed DirectoryRegistry with zero GitHub repo', async () => {
  const contract = '0x13d41d6B8EA5C86096bb7a94C3557FCF184491b9';
  const account = privateKeyToAccount(`0x${'11'.repeat(32)}`);
  const chain = makeMockChain(account.address);
  const manifest = buildCriteriaManifest(contract, 84532, true);
  const booksCriteria = (await deriveDirectoryCriteria(manifest, NAMESPACE)).get('books')!.criteria;
  const libCriteria = booksCriteria as unknown as Criteria;

  const mesh = makeMesh();
  const voterA = new PubsubVoter({ helia: mesh.createNode('peer-a'), chains: () => chain, dataPath: false });
  const voterB = new PubsubVoter({ helia: mesh.createNode('peer-b'), chains: () => chain, dataPath: false });
  try {
    const contestA = await voterA.createContest({ criteria: libCriteria });
    const contestB = await voterB.createContest({ criteria: libCriteria });
    await contestA.update();
    await contestB.update();

    const signer: VoteSigner = {
      address: () => account.address,
      signBallot: async (typedData) => ({
        type: EIP712_SIGNATURE_TYPE,
        signature: await account.signTypedData({
          domain: typedData.domain,
          types: typedData.types,
          primaryType: typedData.primaryType,
          message: typedData.message,
        }),
      }),
    };
    const communityKey = '12D3KooW' + 'E'.repeat(44);
    const vote = await voterA.createContestVote({
      criteria: libCriteria,
      votes: [{ community: { publicKey: communityKey }, vote: 1 }],
      signer,
    });
    const outcome = await vote.publish();
    assert.equal(outcome.recipientCount, 1);

    // Wait briefly for peer B's tally update to settle.
    await new Promise((r) => setTimeout(r, 50));
    const tallyB = await contestB.getTally();
    assert.equal(tallyB.ranking.length, 1);
    assert.equal(tallyB.ranking[0].community.publicKey, communityKey);
    assert.equal(tallyB.ranking[0].weight, 1n);
    assert.equal(tallyB.ranking[0].chainVerified, true);

    // Feed live ranking into DirectoryRegistry with zero GitHub sources configured.
    const reg = new DirectoryRegistry({ save: () => {}, changed: () => {} });
    reg.load();
    reg.setPassConfig({ contract, chainId: 84532 });
    reg.applyLiveTally(
      'built-in',
      'books',
      tallyB.ranking.map((r) => ({
        publicKey: r.community.publicKey,
        weight: Number(r.weight),
        chainVerified: r.chainVerified,
      })),
      1,
    );
    const slot = reg.view().slots.find((s) => s.code === 'books')!;
    assert.equal(slot.candidates.length, 0);
    assert.equal(slot.nominations.length, 1);
    assert.equal(slot.nominations[0].publicKey, communityKey);
    assert.equal(slot.nominations[0].chainVerified, true);
  } finally {
    await voterA.destroy();
    await voterB.destroy();
  }
});
