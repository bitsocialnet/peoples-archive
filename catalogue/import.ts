// Build a verifiable People's Archive catalogue (or sharded collection) from
// modern open-access and public-domain sources.
//
//   corepack yarn catalogue:import gutenberg <pg_catalog.csv|https://...> <out>
//   corepack yarn catalogue:import opds <feed.json|feed.xml|https://...> <out>
//   corepack yarn catalogue:import openalex <works.ndjson|https://...> <out>
//   corepack yarn catalogue:import arxiv <atom.xml|https://...> <out>
//   corepack yarn catalogue:import doab <doab.csv|https://...> <out>
//
// Optional flags:
//   --name "..."           Catalogue name (default derived from source)
//   --about "..."          One-sentence description
//   --namespace "..."      Source ID prefix for OPDS feeds (default "opds")
//   --shard-by <strategy>  none | size | language | year (default "none")
//   --shard-size <n>       Max rows per shard (default 100000)
//   --limit <n>            Max records to import
//   --created YYYY-MM-DD   Deterministic creation date (default today UTC)
//   --max-pages <n>        Max OPDS pages to follow via rel="next" (default 10)
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import type { Book, Rights } from './format.ts';
import { DOAB_RIGHTS, importDoab } from './importers/doab.ts';
import { GUTENBERG_FEED, GUTENBERG_RIGHTS, importGutenbergCsv } from './importers/gutenberg.ts';
import { ARXIV_RIGHTS, OPENALEX_RIGHTS, importArxivAtom, importOpenAlex } from './importers/openalex.ts';
import { importOpds } from './importers/opds.ts';
import { buildCatalogue, writeCatalogue, writeShardedCollection } from './shards.ts';
import type { ShardStrategy } from './shards.ts';

type Source = 'gutenberg' | 'opds' | 'openalex' | 'arxiv' | 'doab';
const sources: readonly Source[] = ['gutenberg', 'opds', 'openalex', 'arxiv', 'doab'];

const usage = `Build a People's Archive catalogue from an open-access or public-domain source.

  catalogue:import <source> <input-or-https-url> <out-folder>

Sources:
  gutenberg   Project Gutenberg CSV (default URL if input is "default")
  opds        OPDS 2.0 JSON or OPDS 1.2 Atom XML feed (Standard Ebooks, OpenStax, OAPEN, ...)
  openalex    OpenAlex open-access works (JSON, NDJSON, or API URL)
  arxiv       arXiv Atom XML feed or API URL
  doab        DOAB / OAPEN open-access books (CSV or JSON)

Options:
  --name "..."                 Catalogue name
  --about "..."                Short description
  --namespace "..."            ID prefix for OPDS feeds (default: opds)
  --shard-by none|size|language|year
  --shard-size <n>             Max records per shard (default: 100000)
  --limit <n>                  Stop after <n> records
  --max-pages <n>              Max OPDS rel="next" pages to crawl (default: 10)
  --created YYYY-MM-DD         Build date (default: today)
`;

async function loadText(input: string): Promise<{ text: string; baseUrl?: string }> {
  if (/^https:\/\//i.test(input)) {
    const reply = await fetch(input, {
      signal: AbortSignal.timeout(60_000),
      headers: { accept: 'application/opds+json, application/atom+xml, application/json, text/csv, */*' },
    });
    if (!reply.ok) throw Error(`${input} answered ${reply.status}.`);
    return { text: await reply.text(), baseUrl: reply.url || input };
  }
  return { text: readFileSync(resolve(input), 'utf8') };
}

const defaultsBySource: Record<Source, { name: string; about: string; rights: Rights | null }> = {
  gutenberg: { name: 'Project Gutenberg', about: 'Public-domain books from Project Gutenberg.', rights: GUTENBERG_RIGHTS },
  opds: { name: 'Open-access OPDS catalogue', about: 'Open-access books imported from an OPDS feed.', rights: null },
  openalex: { name: 'OpenAlex Open Access', about: 'Open-access scholarly papers from OpenAlex.', rights: OPENALEX_RIGHTS },
  arxiv: { name: 'arXiv Preprints', about: 'Open-access preprints from arXiv.', rights: ARXIV_RIGHTS },
  doab: { name: 'DOAB Open Access Books', about: 'Peer-reviewed open-access books from DOAB / OAPEN.', rights: DOAB_RIGHTS },
};

async function run(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      name: { type: 'string' },
      about: { type: 'string' },
      namespace: { type: 'string', default: 'opds' },
      'shard-by': { type: 'string', default: 'none' },
      'shard-size': { type: 'string', default: '100000' },
      limit: { type: 'string', default: '0' },
      'max-pages': { type: 'string', default: '10' },
      created: { type: 'string', default: new Date().toISOString().slice(0, 10) },
    },
  });
  const [rawSource = '', rawInput = '', rawOut = ''] = positionals;
  const source = sources.find((s) => s === rawSource);
  if (!source || !rawInput || !rawOut) {
    process.stdout.write(usage);
    process.exit(rawSource ? 1 : 0);
  }
  const strategy = (['none', 'size', 'language', 'year'].includes(values['shard-by']) ? values['shard-by'] : 'none') as ShardStrategy;
  const shardSize = Math.max(1, Number(values['shard-size']) || 100_000);
  const limit = Math.max(0, Number(values.limit) || 0);
  const maxPages = Math.max(1, Number(values['max-pages']) || 10);
  const input = source === 'gutenberg' && rawInput === 'default' ? GUTENBERG_FEED : rawInput;

  const books: Book[] = [];
  let skipped = 0;
  if (source === 'opds') {
    const seenIds = new Set<string>();
    let current: string | undefined = input;
    for (let page = 0; current && page < maxPages; page++) {
      const { text, baseUrl } = await loadText(current);
      const remaining = limit ? Math.max(0, limit - books.length) : undefined;
      const result = importOpds(text, { namespace: values.namespace, baseUrl, limit: remaining });
      for (const b of result.books) {
        if (seenIds.has(b.id)) continue;
        seenIds.add(b.id);
        books.push(b);
      }
      skipped += result.skipped;
      if (limit && books.length >= limit) break;
      current = result.nextUrl && result.nextUrl !== current ? result.nextUrl : undefined;
    }
  } else {
    const { text } = await loadText(input);
    const result =
      source === 'gutenberg'
        ? importGutenbergCsv(text, { limit })
        : source === 'openalex'
          ? importOpenAlex(text, { limit })
          : source === 'arxiv'
            ? importArxivAtom(text, { limit })
            : importDoab(text, { limit });
    books.push(...result.books);
    skipped = result.skipped;
  }

  if (!books.length) throw Error(`No usable open-access works found (${skipped} skipped).`);
  const meta = defaultsBySource[source];
  const name = (values.name ?? meta.name).slice(0, 60);
  const about = (values.about ?? meta.about).slice(0, 300);
  const out = resolve(rawOut);

  if (strategy === 'none') {
    const built = buildCatalogue(books, { name, about, created: values.created, rights: meta.rights });
    writeCatalogue(out, built, '.part');
    process.stdout.write(
      `${name}: ${built.count.toLocaleString('en')} works (${skipped} skipped) · ${built.parts.length} part(s) · ${(built.bytes / 1e6).toFixed(2)} MB · manifest ${built.sha256}\n`,
    );
  } else {
    const collection = writeShardedCollection(out, books, { name, about, created: values.created, rights: meta.rights, strategy, maxPerShard: shardSize });
    process.stdout.write(
      `${name}: ${collection.total.toLocaleString('en')} works (${skipped} skipped) across ${collection.shards.length} shards (${strategy}) in ${out}\n`,
    );
    for (const s of collection.shards) process.stdout.write(`  ${s.folder} — ${s.count.toLocaleString('en')} works (${(s.bytes / 1e3).toFixed(1)} KB)\n`);
  }
}

if (import.meta.main) {
  run().catch((error: unknown) => {
    process.stderr.write((error instanceof Error ? error.message : String(error)) + '\n');
    process.exit(1);
  });
}
