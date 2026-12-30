import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { SCHEMA, SCHEMA_V4, readManifest } from '../catalogue/format.ts';
import type { Book } from '../catalogue/format.ts';
import { writeShardedCollection } from '../catalogue/shards.ts';
import type { Message } from '../src/bridge.ts';
import { Lists } from './lists.ts';
import type { Community, Posted, Step } from './network.ts';
import { POST, getManifest, getPart, readPost } from './post.ts';
import { buildList, composePost, mirrorFiles, pinListToIpfs, rebuildFromParts } from './publish.ts';

const torrentBook: Book = {
  id: 'frankenstein1818',
  title: 'Frankenstein',
  author: 'Mary Shelley',
  volume: '',
  year: 1818,
  language: 'eng',
  btih: 'a'.repeat(40),
  formats: ['epub', 'text'],
};

const oaBook: Book = {
  id: 'arxiv:2401.12345',
  title: 'Decentralized Preservation',
  author: 'Ada Lovelace',
  volume: '',
  year: 2024,
  language: 'eng',
  btih: '',
  formats: ['pdf'],
  files: [{ format: 'pdf', path: 'arxiv/Decentralized Preservation.pdf', bytes: 0, url: 'https://arxiv.org/pdf/2401.12345.pdf' }],
  doi: '10.48550/arXiv.2401.12345',
};

test('buildList selects schema v3 for torrent books and v4 for open-access works, and pins cleanly to IPFS', async () => {
  const v3 = await buildList([torrentBook], { name: 'Classics', about: 'Public domain', created: '2026-12-27' });
  assert.equal(readManifest(v3.manifest).schema, SCHEMA);
  const inlinePost = await composePost(v3, []);
  assert.ok(inlinePost && readPost(inlinePost).list);

  const v4 = await buildList([oaBook], { name: 'OA Papers', about: 'Open access', created: '2026-12-27' });
  assert.equal(readManifest(v4.manifest).schema, SCHEMA_V4);

  // Pin to simulated IPFS and verify getManifest + getPart can retrieve everything back!
  const ipfsStore = new Map<string, string>();
  let seq = 2;
  const { built: pinned, manifestCid } = await pinListToIpfs(v4, async (text) => {
    // Valid CIDv1-style base32 test address matching isCid() (base32 uses a-z and 2-7).
    const cid = 'b' + String(seq++).padStart(58, 'a');
    ipfsStore.set(cid, text);
    return cid;
  });
  const hostedPost = await composePost(pinned, [`ipfs:${manifestCid}`]);
  assert.ok(hostedPost);
  const parsedPost = readPost(hostedPost);
  assert.equal(parsedPost.schema, POST);
  const fetchedManifest = await getManifest(parsedPost, { text: async (cid) => ipfsStore.get(cid) ?? Promise.reject(Error('missing')) });
  assert.equal(fetchedManifest, pinned.manifest);
  const fetchedPart = await getPart(parsedPost, readManifest(fetchedManifest), 0, { text: async (cid) => ipfsStore.get(cid) ?? Promise.reject(Error('missing')) });
  assert.deepEqual(fetchedPart, pinned.parts[0].data);

  // Rebuilding from parts preserves exact part SHA-256 digests.
  const continued = await rebuildFromParts(readManifest(v3.manifest), v3.parts, v3.covers, { name: 'Classics (Mirror)', created: '2026-12-28' });
  assert.equal(readManifest(continued.manifest).parts[0].sha256, v3.parts[0].sha256);
  const files = mirrorFiles(continued);
  assert.deepEqual(
    files.map((f) => f.path),
    ['manifest.json', `${v3.parts[0].sha256}.part`, 'how-to-mirror.txt'],
  );
});

test('Lists can mirror and continue an offline indexer from local cache and report a listing', async () => {
  const built = await buildList([torrentBook], { name: 'First Editions', about: 'Early texts', created: '2026-12-27' });
  const postText = (await composePost(built, []))!;
  const communityKey = '12D3KooW' + 'A'.repeat(44);
  const posted: Posted = { cid: 'QmPost1', author: '12D3KooW' + 'B'.repeat(44), timestamp: 1700000000, content: postText };
  let offline = false;
  const published: { community: string; title?: string; text: string; parent?: string }[] = [];
  const revised: { cid: string; text: string }[] = [];
  const votes: [string, boolean][] = [];
  let topics: Message[] = [];
  let others: Posted[] = [];
  const cache = new Map<string, Uint8Array<ArrayBuffer>>();

  const lists = new Lists({
    search: () => {},
    openNetwork: () => ({
      ask: (async (method: string, ...args: unknown[]) => {
        const done = (cid: string): Step => ({ cid, author: '12D3KooW' + 'C'.repeat(44), timestamp: 1700000500, waiting: false });
        if (method === 'vote') {
          votes.push([args[1] as string, args[2] as boolean]);
          return done(args[1] as string);
        }
        if (method === 'revise') {
          revised.push({ cid: args[1] as string, text: args[2] as string });
          return done(args[1] as string);
        }
        if (method === 'community') {
          if (offline) throw Error('timeout');
          const c: Community = {
            key: communityKey,
            title: 'Books Hub',
            posts: [{ ...posted, votes: 4 }, ...others],
            complete: true,
            fit: { kind: 'made', why: '', notes: [], rules: [] },
            messages: [],
            topics,
            writing: [],
          };
          return c;
        }
        if (method === 'say') {
          const [to, post] = args as [string, { title?: string; text: string; parent?: string }];
          published.push({ community: to, title: post.title, text: post.text, ...(post.parent && { parent: post.parent }) });
          return done('QmNew' + published.length);
        }
        throw Error('unexpected ' + method);
      }) as never,
      close: () => {},
    }),
    save: () => {},
    me: () => ({ key: '12D3KooW' + 'C'.repeat(44), name: 'Curator', privateKey: 'secret' }),
    kept: {
      get: async (digest) => cache.get(digest),
      put: async (digest, data) => {
        cache.set(digest, data);
      },
    },
    read: () => Promise.reject(Error('none')),
    changed: () => {},
  });

  lists.start({});
  const offer = await lists.look(communityKey);
  assert.ok('lists' in offer && offer.lists.length === 1);
  const key = offer.lists[0].key;
  await lists.add(key);
  await new Promise((r) => setTimeout(r, 25));

  // Populate cache by mirroring once while online, then go completely offline.
  const firstMirror = await lists.mirror(key);
  assert.equal(firstMirror.missingParts, 0);
  assert.equal(firstMirror.count, 1);

  offline = true;
  // Even with the original community unreachable, mirroring and continuing work from verified cache!
  const offlineMirror = await lists.mirror(key);
  assert.equal(offlineMirror.missingParts, 0);

  const takeover = await lists.continueList({ key, community: communityKey, name: 'First Editions (Continued)' });
  assert.ok('cid' in takeover);
  assert.equal(published.length, 1);
  assert.equal(readPost(published[0].text).name, 'First Editions (Continued)');

  // Report a listing to the community that hosts the indexer.
  const report = await lists.reportListing({
    listKey: key,
    bookId: torrentBook.id,
    title: torrentBook.title,
    reason: 'Wrong publication year',
    details: 'Title page shows 1831 revision.',
  });
  assert.ok('cid' in report);
  assert.equal(published.length, 2);
  assert.ok(published[1].text.includes('Wrong publication year'));

  // Once the app has seen the post, a report goes below it.
  offline = false;
  topics = [{ cid: 'QmPost1', thread: 'QmPost1', community: communityKey, about: [], author: posted.author, alias: '', title: 'First Editions', text: 'Early texts', source: true, timestamp: 1700000000 }]; // prettier-ignore
  await lists.listen();
  assert.ok('cid' in (await lists.reportListing({ listKey: key, bookId: torrentBook.id, title: torrentBook.title, reason: 'Broken file', details: '' })));
  assert.deepEqual([published[2].parent, published[2].title], ['QmPost1', undefined]);
  assert.match(published[2].text, /^Broken file: /);

  // A vote for the source, which counts at once.
  assert.deepEqual(await lists.vote('unknown', true), { reason: 'format' });
  assert.ok('cid' in (await lists.vote('QmPost1', true)));
  const seen = () => lists.view().shared.map(({ cid, votes, voted }) => [cid, votes, voted]);
  assert.deepEqual([votes, seen()], [[['QmPost1', true]], [['QmPost1', 5, true]]]);

  // Sharing one's own again changes the post that is there.
  const mine: Posted = { ...posted, cid: 'QmMine', author: '12D3KooW' + 'C'.repeat(44) };
  others = [mine];
  assert.ok('cid' in (await lists.continueList({ key, community: communityKey, name: 'First Editions', about: 'With covers' })));
  assert.equal(published.length, 3);
  assert.deepEqual(revised.map(({ cid, text }) => [cid, readPost(text).about]), [['QmMine', 'With covers']]); // prettier-ignore
  lists.close();
});

test('hosted takeover preserves exact original manifest digest, rejects stale mirrors, and pins rebuilt manifest to IPFS when enabled', async () => {
  let full = false;
  // Build a hosted list from an earlier date so any accidental date rewrite would break mirror SHA-256.
  const oldBuilt = await buildList([torrentBook], { name: 'Archive Shelf', about: 'Hosted', created: '2025-01-15' });
  const mirrorBase = 'https://mirror.example/shelf/';
  const oldPost = (await composePost(oldBuilt, [mirrorBase]))!;
  const communityKey = '12D3KooW' + 'A'.repeat(44);
  const posted: Posted = { cid: 'QmHosted1', author: '12D3KooW' + 'B'.repeat(44), timestamp: 1700000000, content: oldPost };

  const hostedFiles = new Map<string, Uint8Array>([
    [`${mirrorBase}manifest.json`, new TextEncoder().encode(oldBuilt.manifest)],
    [`${mirrorBase}${oldBuilt.parts[0].sha256}.part`, oldBuilt.parts[0].data],
  ]);
  const published: string[] = [];
  const pinnedIpfs = new Map<string, string>();
  let cidSeq = 2;
  const cache = new Map<string, Uint8Array<ArrayBuffer>>();

  const lists = new Lists({
    search: () => {},
    fetch: (async (url: unknown) => {
      const hit = hostedFiles.get(String(url));
      return hit ? new Response(new Uint8Array(hit)) : new Response('missing', { status: 404 });
    }) as unknown as typeof fetch,
    pinIpfs: async (text) => {
      const cid = 'b' + String(cidSeq++).padStart(58, 'a');
      pinnedIpfs.set(cid, text);
      return cid;
    },
    openNetwork: () => ({
      ask: (async (method: string, ...args: unknown[]) => {
        if (method === 'community') {
          return {
            key: communityKey,
            title: 'Hosted Hub',
            posts: [posted],
            complete: true,
            fit: { kind: 'made', why: '', notes: [], rules: [] },
            messages: [],
            writing: [],
          } satisfies Community;
        }
        if (method === 'say') {
          const [, post] = args as [string, { text: string }];
          published.push(post.text);
          return { cid: 'QmOut' + published.length, author: '12D3KooW' + 'C'.repeat(44), timestamp: 1700000500, waiting: false } satisfies Step;
        }
        throw Error('unexpected ' + method);
      }) as never,
      close: () => {},
    }),
    save: () => (full ? Promise.reject(Error('disk')) : undefined),
    me: () => ({ key: '12D3KooW' + 'C'.repeat(44), name: 'Curator', privateKey: 'secret' }),
    kept: {
      get: async (d) => cache.get(d),
      put: async (d, data) => {
        cache.set(d, data);
      },
    },
    read: () => Promise.reject(Error('none')),
    changed: () => {},
  });

  lists.start({});
  const offer = await lists.look(communityKey);
  assert.ok('lists' in offer);
  const key = offer.lists[0].key;
  await lists.add(key);
  await new Promise((r) => setTimeout(r, 30));
  // Cache parts locally first.
  const origMirror = await lists.mirror(key);
  assert.equal(origMirror.missingParts, 0);

  // 1. Continuing with unchanged metadata preserves the exact original manifest digest so existing mirror URL verifies.
  const sameRes = await lists.continueList({ key, community: communityKey, name: 'Archive Shelf', about: 'Hosted', at: [mirrorBase], pinIpfs: false });
  assert.ok('cid' in sameRes);
  const parsedSame = readPost(published[0]);
  assert.equal(parsedSame.sha256, oldBuilt.manifestSha256);
  assert.deepEqual(parsedSame.at, [mirrorBase]);

  // 2. Continuing with changed metadata against the OLD mirror URL without IPFS pinning is rejected (no broken post!).
  const mismatch = await lists.continueList({ key, community: communityKey, name: 'Renamed Shelf', about: 'Hosted', at: [mirrorBase], pinIpfs: false });
  assert.ok('reason' in mismatch && mismatch.reason === 'mirror-mismatch' && mismatch.needsHosting === true);
  assert.equal(published.length, 1);

  // 3. Exporting the mirror WITH the new name produces the exact rebuilt manifest that verifies when hosted!
  const renamedMirror = await lists.mirror(key, { name: 'Renamed Shelf', about: 'Hosted' });
  const newMirrorBase = 'https://new-mirror.example/renamed/';
  for (const f of renamedMirror.files) hostedFiles.set(newMirrorBase + f.path, f.data);
  const hostedRenamed = await lists.continueList({ key, community: communityKey, name: 'Renamed Shelf', about: 'Hosted', at: [newMirrorBase], pinIpfs: false });
  assert.ok('cid' in hostedRenamed);
  assert.equal(published.length, 2);

  // 4. With pinIpfs enabled against a stale mirror URL, it pins the rebuilt manifest to IPFS and publishes ipfs:<cid> instead of the stale URL!
  const pinnedTakeover = await lists.continueList({ key, community: communityKey, name: 'IPFS Shelf', about: 'Hosted', at: [mirrorBase], pinIpfs: true });
  assert.ok('cid' in pinnedTakeover && pinnedTakeover.ipfsCid);
  const parsedPinned = readPost(published[2]);
  assert.deepEqual(parsedPinned.at, ['ipfs:' + pinnedTakeover.ipfsCid]);
  assert.ok(pinnedIpfs.has(pinnedTakeover.ipfsCid));

  // 5. A collection that the reader made is only on this device, until its copy is online and it is shared.
  // It is only there once it has been saved.
  const locals = () => lists.view().lists.filter((l) => l.local);
  full = true;
  assert.deepEqual(await lists.addBooks({ name: 'New Hosted List', about: 'Fresh', books: [oaBook] }), { ok: false, reason: 'disk' });
  assert.deepEqual(locals(), []);
  full = false;
  const added = await lists.addBooks({ name: 'New Hosted List', about: 'Fresh', books: [oaBook] });
  assert.ok(added.ok);
  const own = lists.view().lists.find((l) => l.key === added.key);
  assert.deepEqual([own?.name, own?.count, own?.local, own?.from], ['New Hosted List', 1, true, undefined]);
  assert.equal(published.length, 3);
  const again = await lists.addBooks({ name: 'New Hosted List', about: 'Fresh', books: [oaBook] });
  assert.deepEqual(again, added);
  // Adding it once more also turns it on.
  lists.turn(added.key, false);
  await lists.addBooks({ name: 'New Hosted List', about: 'Fresh', books: [oaBook] });
  assert.equal(locals()[0].on, true);
  // Another book can go into it later. It keeps its name and its place.
  const second = { name: '', about: '', books: [{ ...oaBook, id: 'oa:second', title: 'A second book' }], into: added.key };
  full = true;
  assert.deepEqual(await lists.addBooks(second), { ok: false, reason: 'disk' });
  assert.deepEqual(locals().map((l) => [l.key, l.count]), [[added.key, 1]]); // prettier-ignore
  full = false;
  const more = await lists.addBooks(second);
  assert.ok(more.ok);
  assert.deepEqual(locals().map((l) => [l.key, l.name, l.count]), [[more.key, 'New Hosted List', 2]]); // prettier-ignore
  // The one it was meant for has been replaced since.
  assert.deepEqual(await lists.addBooks(second), { ok: false, reason: 'gone' });
  assert.deepEqual(await lists.addBooks({ name: 'Nothing', about: '', books: [] }), { ok: false, reason: 'empty' });
  const draft = await lists.mirror(more.key);
  const draftBase = 'https://new-host.example/fresh/';
  for (const f of draft.files) hostedFiles.set(draftBase + f.path, f.data);
  const draftPublished = await lists.continueList({ key: more.key, community: communityKey, at: [draftBase], pinIpfs: false });
  assert.ok('cid' in draftPublished);
  lists.close();
});

test('followCommunity rebinds cross-posted catalogues so switching communities preserves shared lists', async () => {
  const built = await buildList([torrentBook], { name: 'Shared Classics', about: 'Cross-posted', created: '2026-12-28' });
  const postText = (await composePost(built, []))!;
  const communityA = '12D3KooW' + 'A'.repeat(44);
  const communityB = '12D3KooW' + 'B'.repeat(44);
  const authorKey = '12D3KooW' + 'D'.repeat(44);
  const postA: Posted = { cid: 'QmCrossA', author: authorKey, timestamp: 1700000100, content: postText };
  const postB: Posted = { cid: 'QmCrossB', author: authorKey, timestamp: 1700000200, content: postText };

  const lists = new Lists({
    search: () => {},
    openNetwork: () => ({
      ask: (async (method: string, address: string) => {
        if (method === 'community') {
          const isA = address === communityA;
          return {
            key: isA ? communityA : communityB,
            title: isA ? 'Old Winner' : 'New Winner',
            posts: [isA ? postA : postB],
            complete: true,
            fit: { kind: 'made', why: '', notes: [], rules: [] },
            messages: [],
            writing: [],
          } satisfies Community;
        }
        throw Error('unexpected ' + method);
      }) as never,
      close: () => {},
    }),
    save: () => {},
    me: () => undefined,
    read: () => Promise.reject(Error('none')),
    changed: () => {},
  });

  lists.start({});
  const first = await lists.followCommunity(communityA);
  assert.equal(first.added, 1);
  assert.deepEqual(first.keys, [lists.view().lists[0].key]);
  assert.equal(first.followed, 1);

  // Switch to communityB which cross-posts the exact same catalogue (same author/name).
  const next = await lists.followCommunity(communityB);
  assert.equal(next.added, 0);
  assert.deepEqual(next.keys, []);
  assert.equal(next.followed, 1);

  // Dropping communityA MUST NOT delete the shared catalogue now bound to communityB!
  const dropped = await lists.unfollowCommunity(communityA);
  assert.equal(dropped, 0);
  assert.equal(lists.view().lists.length, 1);
  assert.equal(lists.view().lists[0].from?.community, communityB);
  lists.close();
});

test('Lists inspects a sharded collection.json, verifies SHA-256, subscribes to direct shards, and mirrors them', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pa-shard-list-'));
  try {
    const books: Book[] = [
      oaBook,
      {
        ...oaBook,
        id: 'arxiv:2402.00001',
        title: 'Archives Ouvertes',
        language: 'fre',
        files: [{ format: 'pdf', path: 'arxiv/Archives Ouvertes.pdf', bytes: 0, url: 'https://arxiv.org/pdf/2402.00001.pdf' }],
        doi: '10.48550/arXiv.2402.00001',
      },
    ];
    writeShardedCollection(dir, books, { name: 'OA Shards', about: 'By language', created: '2026-12-27', rights: null, strategy: 'language' });

    const mockFetch = (async (url: unknown) => {
      const path = new URL(String(url)).pathname.replace(/^\/col\//, '');
      const full = join(dir, path);
      try {
        return new Response(readFileSync(full));
      } catch {
        return new Response('missing', { status: 404 });
      }
    }) as unknown as typeof fetch;

    const lists = new Lists({
      search: () => {},
      openNetwork: () => ({ ask: () => Promise.reject(Error('unused')), close: () => {} }),
      fetch: mockFetch,
      save: () => {},
      me: () => undefined,
      read: () => Promise.reject(Error('none')),
      changed: () => {},
    });
    lists.start({});

    const inspected = await lists.open('oa.example/col');
    assert.equal(inspected.kind, 'collection');
    if (inspected.kind !== 'collection') return;
    assert.equal(inspected.collection.shards.length, 2);

    // Rejects mismatched SHA-256.
    const bad = await lists.addDirectShard(inspected.baseUrl + inspected.collection.shards[0].folder, '0'.repeat(64));
    assert.deepEqual(bad, { ok: false, reason: 'integrity' });

    // Accepts valid shard, loads its verified part, and mirrors cleanly.
    const shard = inspected.collection.shards[0];
    const ok = await lists.addDirectShard(inspected.baseUrl + shard.folder, shard.sha256);
    const key = 'direct:' + inspected.baseUrl + shard.folder;
    assert.deepEqual(ok, { ok: true, key });
    const mirror = await lists.mirror(key);
    assert.equal(mirror.missingParts, 0);
    assert.equal(mirror.count, shard.count);
    lists.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('collections that are saved at the same moment keep each other’s books', async () => {
  const kept = new Map<string, Uint8Array<ArrayBuffer>>();
  let refused = 0;
  const lists = new Lists({
    search: () => {},
    openNetwork: () => ({ ask: () => Promise.reject(Error('unused')), close: () => {} }),
    kept: { get: (sha) => Promise.resolve(kept.get(sha)), put: (sha, data) => Promise.resolve(void kept.set(sha, data)) },
    save: () => (refused-- > 0 ? Promise.reject(Error('full')) : Promise.resolve()),
    me: () => undefined,
    read: () => Promise.reject(Error('none')),
    changed: () => {},
  });
  lists.start({});
  const first = await lists.addBooks({ name: 'Mine', about: '', books: [torrentBook] });
  assert.ok(first.ok);
  const more = (id: string, into: string) => lists.addBooks({ name: 'Mine', about: '', books: [{ ...torrentBook, id, title: id }], into });
  // The second one names the version that the first one replaces.
  const [a, b] = await Promise.all([more('emma', first.key), more('persuasion', first.key)]);
  assert.ok(a.ok);
  assert.deepEqual(b, { ok: false, reason: 'gone' });
  // The first of these can't be saved. That takes nothing from the second.
  refused = 1;
  const [failed, last] = await Promise.all([more('walden', a.key), more('persuasion', a.key)]);
  assert.deepEqual(failed, { ok: false, reason: 'disk' });
  assert.ok(last.ok);
  assert.equal((await lists.mirror(last.key)).count, 3);
  lists.close();
});
