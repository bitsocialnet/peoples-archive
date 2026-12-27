import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { of as cidOf } from 'typestub-ipfs-only-hash';
import { catalogue, citation, read } from './reader.ts';
import type { Capture, Group, Note } from './reader.ts';

const load = (file: string): unknown => JSON.parse(readFileSync(new URL('example/' + file + '.json', import.meta.url), 'utf8'));
const discussion = () => load('discussion') as Group[];
const indexer = () => load('indexer') as { records: Capture[]; hits: Record<string, string[]> };
const find = (notes: Note[], test: (note: Note) => boolean): Note => {
  const note = notes.find(test);
  assert.ok(note);
  return note;
};
const link = 'https://www.gutenberg.org/ebooks/42324';

test('a specific source in a link field or a sentence, never a guess', () => {
  assert.equal(citation({ link }), 42324);
  assert.equal(citation({ content: 'Correction. See ' + link + '.' }), 42324);
  assert.equal(citation({ link, content: link }), 42324);
  assert.equal(citation({ content: '1831 edition #42324' }), null);
  for (const extra of ['?author=123', '/other', '#id', '.example', 'xyz']) {
    assert.equal(citation({ content: link + extra }), null);
  }
  assert.equal(citation({ link: link.replace('.org', '.org.example') }), null);
  assert.equal(citation({ link, content: 'Also ' + link.replace('42324', '41445') }), null);
  assert.equal(citation({ link, content: '[also](' + link.replace('42324', '41445') + ')' }), null);
  assert.equal(citation({ content: 'https://example.com/?next=' + link }), null);
});

test('one target, two groups, one reply from the other edition’s thread', async () => {
  const original = discussion();
  const notes = await read(original);
  assert.deepEqual(
    notes.map((n) => n.pg),
    [41445, 42324, 42324],
  );
  assert.equal(new Set(notes.filter((n) => n.pg === 42324).map((n) => n.community)).size, 2);
  assert.deepEqual(
    notes.map((n) => n.alias),
    [true, false, true],
  );
  assert.equal(notes[2].thread, notes[0].cid);
  assert.equal(notes[2].parentPg, 41445);
  assert.equal(notes[2].alias, true);
  assert.doesNotMatch(JSON.stringify(notes), /wallet|0x[0-9a-f]{40}/i);
  assert.deepEqual(await read([original[1]]), [notes[1]]);
  assert.deepEqual(await read([original[0]]), [notes[0], notes[2]]);
});

test('the archive preserves all three originals plus a later signed mistake', async () => {
  const before = await read(discussion());
  const { records, hits } = indexer();
  const after = await read({ records });
  assert.equal(after.length, 4);
  for (const original of before)
    assert.deepEqual(
      after.find((n) => n.cid === original.cid),
      original,
    );
  const added = find(after, (n) => !before.some((old) => old.cid === n.cid));
  assert.match(added.content, /1818 and has no new introduction/);
  assert.equal(added.pg, 42324);
  assert.equal(catalogue.find((c) => c.pg === added.pg)?.year, 1831);
  assert.deepEqual(new Set(hits.text), new Set([before[2].cid, added.cid]));
  assert.deepEqual(hits.link, [before[1].cid]);
  assert.deepEqual(hits.both, []);
  assert.deepEqual(new Set(hits.subject), new Set(before.slice(0, 2).map((p) => p.cid)));
  assert.deepEqual(new Set(hits.best), new Set(hits.subject));
  assert.equal(after.filter((n) => n.pg === 42324).length, 3);
  assert.ok(after.every((n) => readFileSync(new URL('example/session.txt', import.meta.url), 'utf8').includes(n.cid)));
});

test('delivery order and repetition cannot multiply identical evidence', async () => {
  const original = discussion();
  assert.deepEqual(await read([...original, ...original].reverse()), await read(original));
  const { records } = indexer();
  assert.deepEqual(await read({ records: [...records, ...records].reverse() }), await read({ records }));
});

test('omitted originals, orphan replies and wrong group bindings fail', async () => {
  const { records } = indexer();
  await assert.rejects(read({ records: records.filter((r) => r.original?.depth !== 0) }), /parent/);
  await assert.rejects(read({ records: records.map((r) => ({ ...r, original: null })) }), /original/);
  const [a, b] = discussion();
  await assert.rejects(read([{ ...a, key: b.key }]), /community/);
  b.posts[0].replies = a.posts[0].replies;
  await assert.rejects(read([b]), /community|thread/);
});

test('unverified Indexer summaries cannot rewrite anything', async () => {
  const input = indexer();
  const before = await read(input);
  for (const row of input.records) {
    row.link = 'https://www.gutenberg.org/ebooks/46';
    row.content = row.title = 'summary only';
  }
  assert.deepEqual(await read(input), before);
});

test('changed link fails CID and signature checks separately', async () => {
  const input = discussion();
  const first = input[0].posts[0];
  first.raw = first.raw.replace('ebooks/41445', 'ebooks/42324');
  await assert.rejects(read(input), /CID/);
  first.cid = await cidOf(first.raw);
  await assert.rejects(read(input), /signature verification/);
});
