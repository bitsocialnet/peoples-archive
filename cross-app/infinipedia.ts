// Untouched material published before this trial. No requests to Wikipedia or the cited sites.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Infinipedia is a separate checkout. Only what this check reads is described here.
type Source = { url: string };
type Edition = { index: { revisions: { sources: Source[] }[] } };
type Entry = { title: string; cid: string; sources: Source[] };
const at = (file: string) => new URL('../../infinipedia/' + file, import.meta.url);
const { verifyEdition } = (await import(at('src/lib/edition.ts').href)) as { verifyEdition: (edition: Edition, key: string) => Promise<{ entries: Entry[] }> };
const { guides } = (await import(at('src/data/guides.ts').href)) as { guides: { sides: { source: Source }[] }[] };
const identity = JSON.parse(readFileSync(at('src/data/planetary-identity.json'), 'utf8')) as { publicKey: string };
const document = JSON.parse(readFileSync(at('public/editions/planetary-desk.json'), 'utf8')) as Edition;
const { entries } = await verifyEdition(document, identity.publicKey);
const changed = structuredClone(document);
changed.index.revisions[0].sources[0].url = 'https://example.org/';
await assert.rejects(verifyEdition(changed, identity.publicKey), /signature/);

const citedBy = new Map<string, Pick<Entry, 'title' | 'cid'>[]>();
for (const { title, cid, sources } of entries) {
  for (const { url } of sources) {
    citedBy.set(url, [...(citedBy.get(url) ?? []), { title, cid }]);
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
