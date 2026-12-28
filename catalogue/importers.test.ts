import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { SCHEMA_V4, decodePart, encodePart, isDirectBook, readManifest, validBook } from './format.ts';
import type { Book } from './format.ts';
import { importDoab } from './importers/doab.ts';
import { importGutenbergCsv } from './importers/gutenberg.ts';
import { importArxivAtom, importOpenAlex } from './importers/openalex.ts';
import { importOpds } from './importers/opds.ts';
import { buildCatalogue, readCollection, writeShardedCollection } from './shards.ts';
import { Store } from './store.ts';
import type { Database } from './store.ts';

const memDb = (): Database => new DatabaseSync(':memory:') as unknown as Database;

test('catalogue/4 supports open-access direct locators, SHA-256 digests, and DOIs', () => {
  const paper: Book = {
    id: 'openalex:W4210001',
    title: 'A Decentralized Preservation Protocol',
    author: 'Ada Lovelace',
    volume: '',
    year: 2025,
    language: 'eng',
    btih: '',
    formats: ['pdf'],
    files: [
      {
        format: 'pdf',
        path: 'openalex/A Decentralized Preservation Protocol.pdf',
        bytes: 420_000,
        url: 'https://arxiv.org/pdf/2501.00001.pdf',
        sha256: 'a'.repeat(64),
      },
    ],
    doi: '10.48550/arXiv.2501.00001',
  };
  assert.equal(validBook(paper), true);
  assert.equal(isDirectBook(paper), true);
  // HTTP (non-HTTPS) open URLs are rejected.
  assert.equal(
    validBook({
      ...paper,
      files: [{ ...paper.files![0], url: 'http://insecure.example/a.pdf' }],
    }),
    false,
  );
  // Missing URL when btih is empty is rejected.
  assert.equal(
    validBook({
      ...paper,
      files: [{ format: 'pdf', path: 'openalex/a.pdf', bytes: 100 }],
    }),
    false,
  );
  // Round-trip encode/decode preserves URL, SHA-256, and DOI.
  const encoded = encodePart([paper]);
  const [decoded] = decodePart(encoded, 1);
  assert.deepEqual(decoded, paper);

  // Store indexes DOIs and finds them via raw DOI or doi.org URL.
  const built = buildCatalogue([paper], {
    name: 'OA Papers',
    about: 'Test open access papers',
    created: '2026-12-27',
    rights: { basis: 'CC-BY', country: 'US', publishedUpTo: 0, license: 'CC-BY-4.0' },
  });
  const parsed = readManifest(built.manifest);
  assert.equal(parsed.schema, SCHEMA_V4);
  const store = new Store(memDb(), built.manifest);
  store.insert(decodePart(gunzipSync(built.parts[0].data).toString('utf8'), 1));
  assert.equal(store.search({ text: 'https://doi.org/10.48550/arXiv.2501.00001' }).total, 1);
  assert.equal(store.search({ text: '10.48550/arXiv.2501.00001' }).rows[0].doi, '10.48550/arXiv.2501.00001');
  store.close();
});

test('Project Gutenberg CSV importer parses valid text books and skips audio/malformed rows', () => {
  const csv = [
    'Text#,Type,Issued,Title,Language,Authors,Subjects,LoCC,Bookshelves',
    '1342,Text,1998-06-01,"Pride and Prejudice",en,"Austen, Jane, 1775-1817",Fiction,PR,Best Books Ever',
    '84,Text,1993-10-01,"Frankenstein;\nOr, The Modern Prometheus",en,"Shelley, Mary Wollstonecraft, 1797-1851",Horror,PR,Gothic Fiction',
    '99999,Sound,2005-01-01,"Spoken Word Recording",en,"Reader, A",,,',
  ].join('\n');
  const { books, skipped } = importGutenbergCsv(csv);
  assert.equal(books.length, 2);
  assert.equal(skipped, 1);
  assert.deepEqual(
    books.map((b) => [b.id, b.title, b.author, b.language, b.formats]),
    [
      ['pg:1342', 'Pride and Prejudice', 'Jane Austen', 'eng', ['epub', 'text']],
      ['pg:84', 'Frankenstein;: Or, The Modern Prometheus', 'Mary Wollstonecraft Shelley', 'eng', ['epub', 'text']],
    ],
  );
  assert.equal(books[0].files?.[0].url, 'https://www.gutenberg.org/ebooks/1342.epub3.images');
});

test('OPDS 2.0 JSON and OPDS 1.2 Atom XML importers extract open-access works and skip paywalled links', () => {
  const opds2 = JSON.stringify({
    links: [{ rel: 'next', href: '/opds/page/2.json' }],
    publications: [
      {
        metadata: {
          identifier: 'urn:isbn:9781947172135',
          title: 'Calculus Volume 1',
          author: [{ name: 'Gilbert Strang' }],
          language: 'en',
          published: '2016-03-30',
        },
        links: [
          { rel: 'http://opds-spec.org/acquisition/open-access', href: '/books/calc1.pdf', type: 'application/pdf' },
          { rel: 'http://opds-spec.org/acquisition/buy', href: '/books/calc1.epub', type: 'application/epub+zip' },
        ],
      },
    ],
  });
  const res2 = importOpds(opds2, { namespace: 'openstax', baseUrl: 'https://openstax.org/opds/index.json' });
  assert.equal(res2.books.length, 1);
  assert.equal(res2.nextUrl, 'https://openstax.org/opds/page/2.json');
  assert.deepEqual(res2.books[0].formats, ['pdf']);
  assert.equal(res2.books[0].files?.[0].url, 'https://openstax.org/books/calc1.pdf');

  const opds1 = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/terms/">
  <link rel="next" href="https://standardebooks.org/feeds/opds/all?page=2"/>
  <entry>
    <id>https://standardebooks.org/ebooks/mary-shelley/frankenstein</id>
    <title>Frankenstein</title>
    <author><name>Mary Shelley</name></author>
    <dc:language>en</dc:language>
    <dc:issued>1818</dc:issued>
    <link rel="http://opds-spec.org/acquisition/open-access" type="application/epub+zip" href="/ebooks/mary-shelley/frankenstein/downloads/frankenstein.epub"/>
  </entry>
</feed>`;
  const res1 = importOpds(opds1, { namespace: 'se', baseUrl: 'https://standardebooks.org/feeds/opds/all' });
  assert.equal(res1.books.length, 1);
  assert.equal(res1.books[0].title, 'Frankenstein');
  assert.equal(res1.books[0].year, 1818);
  assert.equal(res1.books[0].files?.[0].url, 'https://standardebooks.org/ebooks/mary-shelley/frankenstein/downloads/frankenstein.epub');
});

test('OpenAlex, arXiv, and DOAB importers import only open-access works with HTTPS locators', () => {
  const oa = importOpenAlex(
    JSON.stringify({
      results: [
        {
          id: 'https://openalex.org/W100',
          doi: 'https://doi.org/10.1234/open.1',
          title: 'Open Knowledge Networks',
          publication_year: 2024,
          language: 'en',
          open_access: { is_oa: true },
          best_oa_location: { is_oa: true, pdf_url: 'https://example.org/open.pdf', license: 'cc-by' },
          authorships: [{ author: { display_name: 'Grace Hopper' } }],
        },
        {
          id: 'https://openalex.org/W101',
          title: 'Paywalled Paper',
          publication_year: 2024,
          open_access: { is_oa: false },
          best_oa_location: { is_oa: false, pdf_url: 'https://closed.example/pay.pdf' },
        },
      ],
    }),
    { requireOpenLicense: true },
  );
  assert.equal(oa.books.length, 1);
  assert.equal(oa.skipped, 1);
  assert.equal(oa.books[0].doi, '10.1234/open.1');

  const arxiv = importArxivAtom(`<feed>
    <entry>
      <id>http://arxiv.org/abs/2401.12345v2</id>
      <published>2024-01-23T00:00:00Z</published>
      <title>Attention Is All You Need Revisited</title>
      <author><name>Alice Smith</name></author>
      <author><name>Bob Jones</name></author>
    </entry>
  </feed>`);
  assert.equal(arxiv.books.length, 1);
  assert.equal(arxiv.books[0].id, 'arxiv:2401.12345');
  assert.equal(arxiv.books[0].files?.[0].url, 'https://arxiv.org/pdf/2401.12345.pdf');

  const doab = importDoab(
    'handle,dc.title,dc.contributor.author,dc.date.issued,dc.language,dc.identifier.doi,bitstream_url\n' +
      '20.500.12657/12345,"Open Textbooks for All","Doe, Jane",2023,en,10.5555/doab.1,https://library.oapen.org/bitstream/12345.pdf\n',
  );
  assert.equal(doab.books.length, 1);
  assert.equal(doab.books[0].author, 'Jane Doe');
  assert.equal(doab.books[0].doi, '10.5555/doab.1');
});

test('sharded collections split books into independently verifiable catalogues', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'pa-shards-'));
  try {
    const books: Book[] = [
      {
        id: 'pg:1',
        title: 'One',
        author: 'A',
        volume: '',
        year: 1850,
        language: 'eng',
        btih: '',
        formats: ['epub'],
        files: [{ format: 'epub', path: 'pg/one.epub', bytes: 0, url: 'https://example.org/1.epub' }],
      },
      {
        id: 'pg:2',
        title: 'Deux',
        author: 'B',
        volume: '',
        year: 1860,
        language: 'fre',
        btih: '',
        formats: ['epub'],
        files: [{ format: 'epub', path: 'pg/two.epub', bytes: 0, url: 'https://example.org/2.epub' }],
      },
      {
        id: 'pg:3',
        title: 'Three',
        author: 'C',
        volume: '',
        year: 2024,
        language: 'eng',
        btih: '',
        formats: ['epub'],
        files: [{ format: 'epub', path: 'pg/three.epub', bytes: 0, url: 'https://example.org/3.epub' }],
      },
    ];
    const col = writeShardedCollection(tmp, books, {
      name: 'Open Books',
      about: 'Sharded test',
      created: '2026-12-27',
      rights: null,
      strategy: 'language',
    });
    assert.equal(col.total, 3);
    assert.equal(col.shards.length, 2);
    const loaded = readCollection(readFileSync(join(tmp, 'collection.json'), 'utf8'));
    assert.equal(loaded.shards[0].count, 2);
    const engManifest = readManifest(readFileSync(join(tmp, loaded.shards[0].folder, 'manifest.json'), 'utf8'));
    assert.equal(engManifest.count, 2);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('a broken feed is read in no more time than a whole one', () => {
  const link = '<link rel="http://opds-spec.org/acquisition" type="application/epub+zip" href="https://example.org/a.epub"/>';
  const whole = `<entry><id>a</id><title><![CDATA[Emma]]></title><author><name>Jane Austen</name></author>${link}</entry>`;
  assert.deepEqual(
    importOpds(`<feed>${whole}</feed>`).books.map((b) => [b.title, b.author]),
    [['Emma', 'Jane Austen']],
  );
  const open = (tag: string) => tag.repeat(Math.floor(1_000_000 / tag.length));
  const before = performance.now();
  for (const tag of ['<entry>', '<entry ', '<title>', '<author>', '<link ', '<![CDATA[', 'a']) {
    assert.deepEqual(importOpds(`<feed>${open(tag)}`).books, []);
    assert.deepEqual(importOpds(`<feed><entry>${open(tag)}</entry></feed>`).books, []);
    assert.deepEqual(importOpds(`<feed><entry><title>Emma</title><link ${open(tag)}></entry></feed>`).books, []);
    assert.deepEqual(importArxivAtom(`<feed>${open(tag)}`).books, []);
    assert.deepEqual(importArxivAtom(`<feed><entry>${open(tag)}</entry></feed>`).books, []);
  }
  // These took minutes when each open tag searched the rest of the feed for its end.
  assert.ok(performance.now() - before < 10_000);
});
