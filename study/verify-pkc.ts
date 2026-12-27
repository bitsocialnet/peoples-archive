// Local interoperability experiment. No persistent keys, transports, publication or peer lookup.
// The optional argument names another study HTML file.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { of as cidOf } from 'typestub-ipfs-only-hash';
import { encodeRecord } from '../protocol/encode.ts';
import { offlineNode } from '../protocol/publish.ts';
import type { Node } from '../protocol/publish.ts';
import { verifyDiscussionReply, verifyDiscussionThread, verifyPublisherRecord } from '../protocol/records.ts';

type Signer = Awaited<ReturnType<Node['createSigner']>>;
const [page = 'study/index.html'] = process.argv.slice(2);

const input = readFileSync(page, 'utf8').split('<script id="catalogue" type="application/json">')[1].split('</script>')[0];
const records = JSON.parse(input) as [number, ...unknown[]][];
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const manifest = JSON.stringify({
  schema: 'peoples-archive/study/1',
  collection: 'pg-selection',
  sequence: 1,
  bytes: Buffer.byteLength(input),
  sha256: sha256(input),
  records: records.length,
});
const pkc = await offlineNode();
try {
  const curator = await pkc.createSigner();
  const hub = await pkc.createSigner();
  const reader = await pkc.createSigner();

  async function localRecord(signer: Signer, communityPublicKey: string, fields: object, depth = 0) {
    const post = await pkc.createComment({ signer, communityPublicKey, ...fields } as Parameters<Node['createComment']>[0]);
    assert.ok(post.raw.pubsubMessageToPublish);
    // Model the depth a community would add. No community acceptance is claimed.
    const raw = encodeRecord({ ...post.raw.pubsubMessageToPublish, depth });
    return { raw, cid: await cidOf(raw) };
  }

  const release = await localRecord(curator, curator.address, {
    title: 'Study catalogue, revision 1',
    content: JSON.stringify({ schema: 'peoples-archive/announcement-study/1', manifestDigest: sha256(manifest) }),
  });
  const verified = await verifyPublisherRecord(release.raw, release.cid, curator.address);
  assert.equal(JSON.parse(verified.content).manifestDigest, sha256(manifest));
  const expected = JSON.parse(manifest) as { bytes: number; sha256: string; records: number };
  const matches = (text: string) => Buffer.byteLength(text) === expected.bytes && sha256(text) === expected.sha256;
  assert.ok(matches(input));
  assert.ok(!matches(input.replace('Frankenstein', 'FrankensteIn')));
  assert.ok(!matches(input.slice(0, -1)));
  await assert.rejects(verifyPublisherRecord(release.raw, release.cid, reader.address));

  const thread = await localRecord(hub, hub.address, {
    crosspost: { cid: release.cid, comment: JSON.parse(release.raw) },
  });
  const target = {
    community: hub.address,
    postCid: thread.cid,
    releaseCid: release.cid,
    publisher: curator.address,
  };
  await verifyDiscussionThread(thread.raw, target);
  assert.notEqual(thread.cid, release.cid);

  const correction = {
    schema: 'peoples-archive/note-study/1',
    record: 'pg:41445',
    editionYear: 1818,
    evidence: 'https://www.gutenberg.org/ebooks/41445',
  };
  const reply = await localRecord(
    reader,
    hub.address,
    {
      parentCid: thread.cid,
      postCid: thread.cid,
      content: JSON.stringify(correction),
    },
    1,
  );
  const checked = await verifyDiscussionReply(reply.raw, reply.cid, target);
  assert.equal(checked.author, reader.address);
  assert.deepEqual(JSON.parse(checked.text), correction);
  assert.ok(records.some((row) => 'pg:' + row[0] === correction.record));
  await assert.rejects(verifyDiscussionReply(reply.raw, reply.cid, { ...target, postCid: release.cid }), /different thread/);

  console.log('PASS', expected.records, 'records,', expected.bytes, 'bytes of catalogue JSON,', Buffer.byteLength(release.raw), 'bytes of announcement');
  console.log('PASS publisher, manifest, data, crosspost and correction. Rejected changed data, truncation, wrong publisher and wrong thread.');
} finally {
  await pkc.destroy();
}
