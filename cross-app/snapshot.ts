// Check the fixed case study. Deliberately show no account addresses or wallet proofs in the page.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { catalogue, read } from './reader.ts';
import type { Capture, Group, Note } from './reader.ts';

const path = (name: string) => new URL(name, import.meta.url);
const fixture = (name: string) => JSON.parse(readFileSync(path('example/' + name + '.json'), 'utf8')) as Group[] | { records: Capture[] };
const find = (notes: Note[], test: (note: Note) => boolean): Note => {
  const note = notes.find(test);
  assert.ok(note);
  return note;
};
const early = await read(fixture('discussion'));
const late = await read(fixture('indexer'));
assert.equal(early.length, 3);
assert.equal(late.length, 4);
for (const note of early)
  assert.deepEqual(
    late.find((n) => n.cid === note.cid),
    note,
  );
const first = find(early, (n) => n.pg === 41445);
const second = find(early, (n) => n.pg === 42324 && !n.thread);
const correction = find(early, (n) => n.thread === first.cid);
const dispute = find(late, (n) => n.thread === second.cid);
assert.match(correction.content, /new introduction is in the revised text/);
assert.match(dispute.content, /from 1818 and has no new introduction/);

// These labels come from the lab UI actions. A signed message does not establish which app authored it.
const labels = new Map([
  [first.community, 'Gothic literature'],
  [second.community, 'Textual criticism'],
]);
const notes = [second, correction, dispute, first].map((n) => ({
  ...n,
  source: labels.get(n.community),
  app: n === correction ? '5chan' : 'Seedit',
  after: n === dispute,
}));
const works = catalogue.filter((c) => [41445, 42324].includes(c.pg));
assert.deepEqual(
  works.map((c) => c.year),
  [1818, 1831],
);
const books = process.argv.indexOf('--books');
if (books > 0) {
  for (const work of works) {
    const bytes = readFileSync(resolve(process.argv[books + 1], work.pg + '.txt'));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), work.sha256);
    const lines = bytes.toString().split(/\r?\n/);
    const heading = (s: string) => lines.findIndex((line) => line.trim() === s) + 1;
    const revised = work.year === 1831;
    assert.equal(lines[54].trim(), work.year + '.');
    assert.equal(heading('INTRODUCTION.'), revised ? 60 : 0);
    assert.equal(heading('PREFACE.'), revised ? 269 : 78);
    assert.equal(heading('LETTER I.'), revised ? 341 : 149);
    console.log('Verified opening of Gutenberg #' + work.pg, work.bytes, 'bytes');
  }
}
const data = JSON.stringify({ works, notes }, null, 2).replaceAll('<', '\\u003c').replaceAll('\n', '\n      ');
const file = path('index.html');
const html = readFileSync(file, 'utf8');
const parts = html.split('<script id="snapshot" type="application/json">');
assert.equal(parts.length, 2);
assert.ok(parts[1].includes('</script>'));
const prev = parts[1].slice(0, parts[1].indexOf('</script>'));
if (process.argv.includes('--write')) {
  assert.ok(books > 0, 'verify both texts before exporting');
  writeFileSync(
    file,
    html.replace(
      '<script id="snapshot" type="application/json">' + prev + '</script>',
      () => '<script id="snapshot" type="application/json">\n      ' + data + '\n    </script>',
    ),
  );
}
const embedded = readFileSync(file, 'utf8').match(/<script id="snapshot" type="application\/json">([^<]+)<\/script>/)?.[1];
assert.ok(embedded);
assert.deepEqual(JSON.parse(embedded), { works, notes });
console.log('PASS  offline view matches both captures and catalogue rows');
