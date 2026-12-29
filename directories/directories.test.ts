import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyRevision, isDirectoryCode, parseDefaults, parseSnapshot, rankCandidates, topCandidates, winnerOf } from './format.ts';
import { DirectoryRegistry } from './registry.ts';
import { NAMESPACE, buildCriteriaManifest, shippedDefaults } from './shipped.ts';
import { buildVoteTypedData, checkCuratorPassBalance, deriveCriteriaIdentity, deriveDirectoryCriteria, tallyBundles, validateCriteria } from './voting.ts';

const keyA = '12D3KooW' + 'A'.repeat(44);
const keyB = '12D3KooW' + 'B'.repeat(44);
const keyC = '12D3KooW' + 'C'.repeat(44);
const keyD = '12D3KooW' + 'D'.repeat(44);

test('BSIP-19 Format 1 parses, deduplicates, and ranks candidates deterministically', () => {
  assert.equal(isDirectoryCode('books'), true);
  assert.equal(isDirectoryCode('sci-fi-2026'), true);
  assert.equal(isDirectoryCode('Books'), false);
  assert.equal(isDirectoryCode('books.bso'), false);

  const snap = parseSnapshot(
    {
      schemaVersion: 1,
      revision: 2,
      directoryCode: 'books',
      communities: [
        { address: 'zeta.bso', publicKey: keyA, score: 5, addedAt: 1000 },
        { address: 'alpha.bso', publicKey: keyB, score: 5, addedAt: 1000 },
        { address: 'early.bso', publicKey: keyC, score: 5, addedAt: 900 },
        { address: 'top.bso', publicKey: keyD, score: 10, addedAt: 2000 },
        // Duplicate by address (case-insensitive) and duplicate by publicKey are ignored.
        { address: 'ALPHA.BSO', score: 99 },
        { address: 'alias.bso', publicKey: keyD, score: 99 },
        // Invalid address ignored.
        { address: 'not valid!!', score: 500 },
      ],
    },
    'books',
  );
  assert.equal(snap.communities.length, 4);
  const ranked = rankCandidates(snap.communities);
  assert.deepEqual(
    ranked.map((c) => c.address),
    ['top.bso', 'early.bso', 'alpha.bso', 'zeta.bso'],
  );
  assert.equal(winnerOf(snap)?.address, 'top.bso');
  assert.deepEqual(
    topCandidates(snap, 3).map((c) => c.address),
    ['top.bso', 'early.bso', 'alpha.bso'],
  );

  // Rejects mismatched code, missing candidates, or unsupported schemaVersion.
  assert.throws(() => parseSnapshot({ schemaVersion: 2, revision: 1, directoryCode: 'books', communities: [{ address: 'a.bso' }] }));
  assert.throws(() => parseSnapshot({ schemaVersion: 1, revision: 1, directoryCode: 'papers', communities: [{ address: 'a.bso' }] }, 'books'));
  assert.throws(() => parseSnapshot({ schemaVersion: 1, revision: 1, directoryCode: 'books', communities: [] }, 'books'));
});

test('BSIP-19 revision monotonicity rejects rollbacks and same-revision conflicts', () => {
  const r2 = parseSnapshot({
    schemaVersion: 1,
    revision: 2,
    directoryCode: 'books',
    communities: [
      { address: 'one.bso', score: 2 },
      { address: 'two.bso', score: 1 },
    ],
  });
  const r1 = parseSnapshot({ schemaVersion: 1, revision: 1, directoryCode: 'books', communities: [{ address: 'two.bso', score: 5 }] });
  const r2Conflict = parseSnapshot({
    schemaVersion: 1,
    revision: 2,
    directoryCode: 'books',
    communities: [
      { address: 'two.bso', score: 5 },
      { address: 'one.bso', score: 2 },
    ],
  });
  const r3 = parseSnapshot({
    schemaVersion: 1,
    revision: 3,
    directoryCode: 'books',
    communities: [
      { address: 'two.bso', score: 5 },
      { address: 'one.bso', score: 2 },
    ],
  });

  assert.equal(applyRevision(r2, r1).status, 'stale');
  assert.equal(applyRevision(r2, r2Conflict).status, 'conflict');
  const upgraded = applyRevision(r2, r3);
  assert.equal(upgraded.status, 'updated');
  if (upgraded.status === 'updated') {
    assert.equal(upgraded.winnerChanged, true);
    assert.equal(upgraded.previousWinner?.address, 'one.bso');
    assert.equal(upgraded.nextWinner?.address, 'two.bso');
  }
  assert.equal(parseDefaults(shippedDefaults).directories.books.directoryCode, 'books');
});

test('BSIP-18 validates criteria, derives deterministic CIDv1 topics, checks ERC-5192 pass, and tallies votes + nominations', async () => {
  const contract = '0x13d41d6B8EA5C86096bb7a94C3557FCF184491b9';
  const manifest = buildCriteriaManifest(contract, 84532, true);
  const derived = await deriveDirectoryCriteria(manifest, NAMESPACE);
  assert.equal(derived.size, 10);
  const books = derived.get('books')!;
  assert.ok(books.cid.startsWith('bafyrei'));
  assert.equal(books.topic, `bitsocial-votes/${books.cid}`);
  assert.equal(books.isTest, true);

  // Determinism: identical criteria document always produces byte-identical CIDv1.
  const again = await deriveCriteriaIdentity(books.criteria);
  assert.equal(again.cid, books.cid);

  // Rejects nested all-in-all and duplicate gate siblings per BSIP-18.
  assert.throws(() =>
    validateCriteria({
      ...books.criteria,
      gate: { all: [{ rule: { type: 'constant', value: 1 } }, { all: [{ rule: { type: 'constant', value: 1 } }, { rule: { type: 'constant', value: 2 } }] }] },
    }),
  );
  assert.throws(() =>
    validateCriteria({
      ...books.criteria,
      gate: { any: [{ rule: { type: 'constant', value: 1 } }, { rule: { type: 'constant', value: 1 } }] },
    }),
  );

  // EIP-712 typed data shape matches frozen v1 BSIP-18 Ballot struct.
  const typed = buildVoteTypedData(again.cidBytes, 84532, 18000, [{ communityPublicKey: keyA, communityName: 'books.bso', vote: 1 }]);
  assert.equal(typed.primaryType, 'Ballot');
  assert.equal(typed.domain.name, 'bitsocial-votes');
  assert.equal(typed.domain.chainId, 84532);

  // ERC-5192 pass ownership check over mock JSON-RPC.
  const calls: string[] = [];
  const check = await checkCuratorPassBalance('https://rpc.example/', contract, '0x' + '1'.repeat(40), (async (_url: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { params: [{ data: string }] };
    calls.push(body.params[0].data.slice(0, 10));
    return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: '0x0000000000000000000000000000000000000000000000000000000000000001' }));
  }) as unknown as typeof fetch);
  assert.equal(check.eligible, true);
  assert.equal(check.supportsErc5192, true);
  assert.deepEqual(calls, ['0x01ffc9a7', '0x70a08231']);

  // LWW tally per voter and unlisted nomination separation.
  const rows = tallyBundles(
    [
      {
        criteriaCid: books.cid,
        contestId: books.criteria.contestId,
        voter: '0xVoter1',
        bucketBlock: 100,
        timestamp: 10,
        votes: [{ communityPublicKey: keyA, vote: 1 }],
        signature: '0x1',
        weight: 1,
      },
      // Voter 1 updates vote in a later bucket to nominate keyC (unlisted).
      {
        criteriaCid: books.cid,
        contestId: books.criteria.contestId,
        voter: '0xVoter1',
        bucketBlock: 200,
        timestamp: 20,
        votes: [{ communityPublicKey: keyC, communityName: 'new-books.bso', vote: 1 }],
        signature: '0x2',
        weight: 1,
      },
      {
        criteriaCid: books.cid,
        contestId: books.criteria.contestId,
        voter: '0xVoter2',
        bucketBlock: 200,
        timestamp: 20,
        votes: [{ communityPublicKey: keyA, vote: 1 }],
        signature: '0x3',
        weight: 1,
      },
    ],
    [{ address: 'books.bso', publicKey: keyA, score: 1 }],
  );
  assert.equal(rows.length, 2);
  assert.equal(rows.find((r) => r.publicKey === keyA)?.isNomination, false);
  assert.equal(rows.find((r) => r.publicKey === keyC)?.isNomination, true);
});

test('DirectoryRegistry supports pluggable custom sources, revision updates, and BSIP-19 change-of-winner notices', async () => {
  let saved = '';
  const files = new Map<string, unknown>([
    [
      'https://coop.example/dirs/coop-directories-defaults.json',
      {
        title: 'Book Coop',
        description: 'Community directory',
        directories: { sci: { directoryCode: 'sci', title: '/sci/ - Open Science', description: 'Open science papers' } },
      },
    ],
    [
      'https://coop.example/dirs/coop-sci-directory.json',
      {
        schemaVersion: 1,
        revision: 1,
        directoryCode: 'sci',
        communities: [
          { address: 'sci-a.bso', publicKey: keyA, score: 2, addedAt: 100 },
          { address: 'sci-b.bso', publicKey: keyB, score: 1, addedAt: 100 },
        ],
      },
    ],
  ]);

  const reg = new DirectoryRegistry({
    fetch: (async (url: unknown) => {
      const value = files.get(String(url));
      return value ? new Response(JSON.stringify(value)) : new Response('not found', { status: 404 });
    }) as unknown as typeof fetch,
    save: (text) => {
      saved = text;
    },
    changed: () => {},
  });
  reg.load();
  const added = reg.addSource({ name: 'Book Coop', namespace: 'coop', baseUrl: 'https://coop.example/dirs/' });
  assert.equal(added.ok, true);
  if (!added.ok) return;

  await reg.refresh(true);
  const slot1 = reg.view().slots.find((s) => s.sourceId === added.source.id && s.code === 'sci')!;
  assert.equal(slot1.winner?.address, 'sci-a.bso');
  assert.equal(slot1.topThree.length, 2);

  // User subscribes to the slot; registry records exact community address.
  reg.recordSubscription(added.source.id, 'sci', ['sci-a.bso']);

  // Remote publishes revision 2 with new winner `sci-b.bso`.
  files.set('https://coop.example/dirs/coop-sci-directory.json', {
    schemaVersion: 1,
    revision: 2,
    directoryCode: 'sci',
    communities: [
      { address: 'sci-b.bso', publicKey: keyB, score: 10, addedAt: 100 },
      { address: 'sci-a.bso', publicKey: keyA, score: 2, addedAt: 100 },
    ],
  });
  await reg.refresh(true);
  const slot2 = reg.view().slots.find((s) => s.sourceId === added.source.id && s.code === 'sci')!;
  // Subscription did NOT move automatically; change-of-winner notice appears instead!
  assert.equal(slot2.winner?.address, 'sci-b.bso');
  assert.deepEqual(slot2.subscription?.subscribedAddresses, ['sci-a.bso']);
  assert.equal(slot2.winnerNotice?.newWinner.address, 'sci-b.bso');

  // User chooses "keep-both".
  assert.equal(reg.resolveWinnerNotice(added.source.id, 'sci', 'keep-both'), true);
  const slot3 = reg.view().slots.find((s) => s.sourceId === added.source.id && s.code === 'sci')!;
  assert.equal(slot3.winnerNotice, undefined);
  assert.deepEqual(slot3.subscription?.subscribedAddresses, ['sci-a.bso', 'sci-b.bso']);

  // Persistence survives reload.
  const reloaded = new DirectoryRegistry({ save: () => {}, changed: () => {} });
  reloaded.load(saved);
  assert.equal(reloaded.view().sources.length, 2);
});

test('DirectoryRegistry reconciles switch, keep-both, auto-switch, and undo with real list subscriptions', async () => {
  const followed = new Set<string>(['sci-a.bso']);
  const failFollow = new Set<string>();
  const reg = new DirectoryRegistry({
    save: () => {},
    sync: {
      follow: async (address) => {
        if (failFollow.has(address)) throw Error('timeout');
        followed.add(address);
      },
      unfollow: async (address) => {
        followed.delete(address);
      },
      drop: () => {},
    },
    changed: () => {},
  });
  reg.load();
  const snap1 = reg.importSnapshot('built-in', {
    schemaVersion: 1,
    revision: 2,
    directoryCode: 'books',
    communities: [{ address: 'sci-a.bso', publicKey: keyA, score: 5, addedAt: 100 }],
  });
  assert.equal(snap1.ok, true);
  reg.recordSubscription('built-in', 'books', ['sci-a.bso']);

  // New winner arrives while unreachable — switch MUST NOT drop old lists or dismiss the notice!
  failFollow.add('sci-b.bso');
  failFollow.add(keyB);
  const snap2 = reg.importSnapshot('built-in', {
    schemaVersion: 1,
    revision: 3,
    directoryCode: 'books',
    communities: [
      { address: 'sci-b.bso', publicKey: keyB, score: 10, addedAt: 100 },
      { address: 'sci-a.bso', publicKey: keyA, score: 5, addedAt: 100 },
    ],
  });
  assert.equal(snap2.ok, true);
  assert.equal(await reg.applyWinnerChoice('built-in', 'books', 'switch'), false);
  assert.equal(followed.has('sci-a.bso'), true);
  assert.ok(reg.view().slots.find((s) => s.code === 'books')?.winnerNotice);

  // Once reachable, switch follows the new winner and drops the old community's lists!
  failFollow.clear();
  assert.equal(await reg.applyWinnerChoice('built-in', 'books', 'switch'), true);
  assert.equal(followed.has('sci-b.bso'), true);
  assert.equal(followed.has('sci-a.bso'), false);
  assert.equal(reg.view().slots.find((s) => s.code === 'books')?.winnerNotice, undefined);

  // Enable auto-switch, import revision 4 with winner sci-c.bso, and verify reconcileAutoSwitches updates real subscriptions.
  reg.setAutoSwitch('built-in', 'books', true);
  const snap3 = reg.importSnapshot('built-in', {
    schemaVersion: 1,
    revision: 4,
    directoryCode: 'books',
    communities: [
      { address: 'sci-c.bso', publicKey: keyC, score: 20, addedAt: 100 },
      { address: 'sci-b.bso', publicKey: keyB, score: 10, addedAt: 100 },
    ],
  });
  assert.equal(snap3.ok, true);
  await reg.reconcileAutoSwitches();
  assert.equal(followed.has('sci-c.bso'), true);
  assert.equal(followed.has('sci-b.bso'), false);

  // Undo restores sci-b.bso and unfollows sci-c.bso.
  assert.equal(await reg.applyWinnerChoice('built-in', 'books', 'undo'), true);
  assert.equal(followed.has('sci-b.bso'), true);
  assert.equal(followed.has('sci-c.bso'), false);

  // If the 64-list cap prevents following any replacement list (followed: 0), switch MUST fail without unfollowing!
  const capped = new Set<string>(['sci-b.bso']);
  const regCapped = new DirectoryRegistry({
    save: () => {},
    sync: {
      follow: async () => ({ added: 0, followed: 0, total: 1 }),
      unfollow: async (address) => {
        capped.delete(address);
      },
      drop: () => {},
    },
    changed: () => {},
  });
  regCapped.load();
  regCapped.importSnapshot('built-in', {
    schemaVersion: 1,
    revision: 2,
    directoryCode: 'books',
    communities: [{ address: 'sci-b.bso', publicKey: keyB, score: 5, addedAt: 100 }],
  });
  regCapped.recordSubscription('built-in', 'books', ['sci-b.bso']);
  regCapped.importSnapshot('built-in', {
    schemaVersion: 1,
    revision: 3,
    directoryCode: 'books',
    communities: [
      { address: 'sci-c.bso', publicKey: keyC, score: 10, addedAt: 100 },
      { address: 'sci-b.bso', publicKey: keyB, score: 5, addedAt: 100 },
    ],
  });
  assert.equal(await regCapped.applyWinnerChoice('built-in', 'books', 'switch'), false);
  assert.equal(capped.has('sci-b.bso'), true);
  assert.ok(regCapped.view().slots.find((s) => s.code === 'books')?.winnerNotice);
});

test('an automatic switch goes by what another tab saves in the middle of it', async () => {
  const community = (address: string, publicKey: string, score: number) => ({ address, publicKey, score, addedAt: 100 });
  const ranking = (revision: number, ...communities: object[]) => ({ schemaVersion: 1, revision, directoryCode: 'books', communities });
  const newer = ranking(3, community('sci-b.bso', keyB, 10), community('sci-a.bso', keyA, 5));
  // `meanwhile` is what another tab does while this one waits for the network.
  // Each list is named after its community. `before` are the ones that the reader already had.
  const switching = async (meanwhile: (other: DirectoryRegistry) => void, before: string[] = []) => {
    const followed = new Set(['sci-a.bso', ...before]);
    const other = new DirectoryRegistry({ save: () => {}, changed: () => {} });
    const reg: DirectoryRegistry = new DirectoryRegistry({
      save: () => {},
      sync: {
        follow: (address) => {
          const keys = [address, address + '/2'].filter((key) => !followed.has(key));
          for (const key of keys) followed.add(key);
          meanwhile(other);
          reg.load(other.text);
          return Promise.resolve({ followed: 2, keys });
        },
        unfollow: (address) => {
          for (const key of followed) if (key.startsWith(address)) followed.delete(key);
          return Promise.resolve();
        },
        drop: (key) => followed.delete(key),
      },
      changed: () => {},
    });
    reg.importSnapshot('built-in', ranking(2, community('sci-a.bso', keyA, 5)));
    reg.recordSubscription('built-in', 'books', ['sci-a.bso']);
    reg.setAutoSwitch('built-in', 'books', true);
    other.load(reg.text);
    reg.importSnapshot('built-in', newer);
    await reg.reconcileAutoSwitches();
    const { subscribedAddresses, previousAddress, autoSwitch } = reg.view().slots.find((s) => s.code === 'books')!.subscription!;
    return { followed: [...followed], subscribedAddresses, previousAddress, autoSwitch };
  };
  const switched = { followed: ['sci-b.bso', 'sci-b.bso/2'], subscribedAddresses: ['sci-b.bso'], previousAddress: 'sci-a.bso', autoSwitch: true };
  assert.deepEqual(await switching(() => {}), switched);
  // The other tab made the same switch. Going back still leads to the community from before it.
  const same = await switching((other) => other.importSnapshot('built-in', newer));
  assert.deepEqual({ ...same, followed: undefined }, { ...switched, followed: undefined });
  assert.ok(same.followed.includes('sci-b.bso'));
  // There the reader turned it off, or chose for themselves.
  const stays = { followed: ['sci-a.bso'], subscribedAddresses: ['sci-a.bso'], previousAddress: undefined };
  assert.deepEqual(await switching((other) => other.setAutoSwitch('built-in', 'books', false)), { ...stays, autoSwitch: false });
  // Lists that they already had from there stay.
  const had = await switching((other) => other.setAutoSwitch('built-in', 'books', false), ['sci-b.bso/2', 'sci-b.bso/old']);
  assert.deepEqual(had, { ...stays, followed: ['sci-a.bso', 'sci-b.bso/2', 'sci-b.bso/old'], autoSwitch: false });
  const kept = await switching((other) => {
    other.setAutoSwitch('built-in', 'books', false);
    other.importSnapshot('built-in', newer);
    other.resolveWinnerNotice('built-in', 'books', 'keep-current');
    other.setAutoSwitch('built-in', 'books', true);
  });
  assert.deepEqual(kept, { ...stays, autoSwitch: true });
  const chosen = await switching((other) => other.recordSubscription('built-in', 'books', ['sci-c.bso']));
  assert.deepEqual(chosen, { ...stays, subscribedAddresses: ['sci-a.bso', 'sci-c.bso'], autoSwitch: true });
});

test('what another tab saved takes the place of what was loaded before', () => {
  const [reg, other] = [0, 1].map(() => new DirectoryRegistry({ save: () => {}, changed: () => {} }));
  const fresh = other.text;
  const communities = [{ address: 'sci-a.bso', publicKey: keyA, score: 5, addedAt: 100 }];
  assert.ok(reg.importSnapshot('built-in', { schemaVersion: 1, revision: 9, directoryCode: 'books', communities }).ok);
  reg.load(fresh);
  assert.deepEqual(JSON.parse(reg.text), JSON.parse(fresh));
});

test('a switch by hand records the community that it followed, also when a newer ranking comes in meanwhile', async () => {
  const community = (address: string, publicKey: string, score: number) => ({ address, publicKey, score, addedAt: 100 });
  const ranking = (revision: number, ...communities: object[]) => ({ schemaVersion: 1, revision, directoryCode: 'books', communities });
  const a = community('sci-a.bso', keyA, 5);
  const followed = new Set(['sci-a.bso']);
  const other = new DirectoryRegistry({ save: () => {}, changed: () => {} });
  const reg: DirectoryRegistry = new DirectoryRegistry({
    save: () => {},
    sync: {
      follow: (address) => {
        followed.add(address);
        other.recordSubscription('built-in', 'books', ['sci-a.bso', 'sci-d.bso']);
        followed.add('sci-d.bso');
        other.importSnapshot('built-in', ranking(4, community('sci-c.bso', keyC, 20), a));
        reg.load(other.text);
        return Promise.resolve({ followed: 1 });
      },
      unfollow: (address) => Promise.resolve(followed.delete(address)),
      drop: () => {},
    },
    changed: () => {},
  });
  reg.importSnapshot('built-in', ranking(2, a));
  reg.recordSubscription('built-in', 'books', ['sci-a.bso']);
  other.load(reg.text);
  reg.importSnapshot('built-in', ranking(3, community('sci-b.bso', keyB, 10), a));
  assert.ok(await reg.applyWinnerChoice('built-in', 'books', 'switch'));
  const slot = reg.view().slots.find((s) => s.code === 'books')!;
  assert.deepEqual([...followed], ['sci-b.bso']);
  assert.deepEqual(slot.subscription?.subscribedAddresses, ['sci-b.bso']);
  assert.equal(slot.subscription?.acknowledgedRevision, 3);
  // The one that came in meanwhile is still to be decided on.
  assert.ok(slot.winnerNotice);
});

test('a community that is chosen again while its lists are being removed stays', async () => {
  const community = (address: string, publicKey: string, score: number) => ({ address, publicKey, score, addedAt: 100 });
  const ranking = (revision: number, ...communities: object[]) => ({ schemaVersion: 1, revision, directoryCode: 'books', communities });
  for (const how of ['by itself', 'by hand']) {
    const followed = new Set(['sci-a.bso']);
    const other = new DirectoryRegistry({ save: () => {}, changed: () => {} });
    const saves: string[] = [];
    const reg: DirectoryRegistry = new DirectoryRegistry({
      save: (text) => void saves.push(text),
      sync: {
        follow: (address) => Promise.resolve(void followed.add(address)),
        unfollow: (address) => {
          // In another tab, which already has the switch, the reader wants both.
          if (address === 'sci-a.bso') {
            other.load(saves.at(-1));
            other.recordSubscription('built-in', 'books', ['sci-a.bso']);
            reg.load(other.text);
          }
          return Promise.resolve(followed.delete(address));
        },
        drop: () => {},
      },
      changed: () => {},
    });
    reg.importSnapshot('built-in', ranking(2, community('sci-a.bso', keyA, 5)));
    reg.recordSubscription('built-in', 'books', ['sci-a.bso']);
    reg.setAutoSwitch('built-in', 'books', how === 'by itself');
    reg.importSnapshot('built-in', ranking(3, community('sci-b.bso', keyB, 10), community('sci-a.bso', keyA, 5)));
    if (how === 'by itself') await reg.reconcileAutoSwitches();
    else await reg.applyWinnerChoice('built-in', 'books', 'switch');
    assert.deepEqual(reg.view().slots.find((s) => s.code === 'books')?.subscription?.subscribedAddresses, ['sci-b.bso', 'sci-a.bso'], how);
    assert.deepEqual([...followed].sort(), ['sci-a.bso', 'sci-b.bso'], how);
  }
});
