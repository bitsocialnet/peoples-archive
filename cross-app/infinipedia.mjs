// Untouched material published before this trial. No requests to Wikipedia or the cited sites.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { verifyEdition } from '../../infinipedia/src/lib/edition.ts';
import { guides } from '../../infinipedia/src/data/guides.ts';
import identity from '../../infinipedia/src/data/planetary-identity.json' with { type: 'json' };

const file = new URL('../../infinipedia/public/editions/planetary-desk.json', import.meta.url);
const document = JSON.parse(readFileSync(file, 'utf8'));
const { entries } = await verifyEdition(document, identity.publicKey);
const changed = structuredClone(document);
changed.index.revisions[0].sources[0].url = 'https://example.org/';
await assert.rejects(verifyEdition(changed, identity.publicKey), /signature/);

const citedBy = new Map();
for (const { title, cid, sources } of entries) {
  for (const { url } of sources) {
    if (!citedBy.has(url)) citedBy.set(url, []);
    citedBy.get(url).push({ title, cid });
  }
}
const unsigned = guides.flatMap((guide) => guide.sides.map(({ source }) => source.url));
const all = new Set([...citedBy.keys(), ...unsigned]);
const summary = {
  signedRevisions: entries.length,
  editorialKeys: 1,
  references: entries.reduce((n, entry) => n + entry.sources.length, 0),
  signedUrls: citedBy.size,
  unsignedGuides: guides.length,
  unsignedReferences: unsigned.length,
  unsignedUrls: new Set(unsigned).size,
  overlap: [...new Set(unsigned)].filter((url) => citedBy.has(url)),
  distinctUrls: all.size,
  gutenberg: [...all].filter((url) => /^https:\/\/www\.gutenberg\.org\/ebooks\/[1-9]\d*$/.test(url)).length,
  citedBy: Object.fromEntries([...citedBy].sort(([a], [b]) => (a < b ? -1 : 1))),
};
assert.equal(summary.references, 9);
assert.equal(summary.signedUrls, 5);
assert.equal([...citedBy.values()].filter((refs) => refs.length === 3).length, 2);
assert.equal(summary.gutenberg, 0);
process.stdout.write(JSON.stringify(summary, null, 2) + '\n');
