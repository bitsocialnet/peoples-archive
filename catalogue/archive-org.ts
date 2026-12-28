// Read the Internet Archive's public search index and keep the scanned books
// that may be shared: its public-domain mark AND a publication year up to the
// cutoff. Metadata only. No book is downloaded.
//
//   node catalogue/archive-org.ts [outdir]
//
// Two compressed files per range of years: the books, and which file formats
// they come in. A finished file is skipped, so an interrupted run continues
// where it stopped.
import { createWriteStream, existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { once } from 'node:events';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createGzip, gzipSync } from 'node:zlib';

// United States: works published before January 1, 1931 are in the public domain in 2026.
export const CUTOFF = 1930;
const SCRAPE = 'https://archive.org/services/search/v1/scrape';
const FIELDS = 'identifier,title,creator,volume,year,language,btih,downloads,item_size';
// Ranges hold roughly equal numbers of books.
const RANGES: [number, number][] = [
  [1000, 1819],
  [1820, 1849],
  [1850, 1864],
  [1865, 1875],
  [1876, 1884],
  [1885, 1890],
  [1891, 1895],
  [1896, 1899],
  [1900, 1902],
  [1903, 1905],
  [1906, 1908],
  [1909, 1911],
  [1912, 1914],
  [1915, 1917],
  [1918, 1921],
  [1922, CUTOFF],
];
const WORKERS = 4;

type Field = string | number | (string | number)[];
export type Item = {
  identifier: string;
  title?: Field;
  creator?: Field;
  volume?: Field;
  year?: Field;
  language?: Field;
  btih?: Field;
  downloads?: Field;
};
type Page = { items: Item[]; total: number; cursor?: string };

export const query = (from: number, to: number) =>
  `mediatype:texts AND possible-copyright-status:NOT_IN_COPYRIGHT AND format:"Archive BitTorrent" AND year:[${from} TO ${to}]`;

export async function page(params: Record<string, string>): Promise<Page> {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(SCRAPE + '?' + new URLSearchParams(params), {
        headers: { 'User-Agent': 'open-catalogue-importer/0.1' },
        signal: AbortSignal.timeout(120_000),
      });
      if (!response.ok) throw Error('HTTP ' + response.status);
      return (await response.json()) as Page;
    } catch (error) {
      if (attempt === 6) throw error;
      await delay(attempt * 5000);
    }
  }
}

// Asking for the formats of every book takes hours. Asking which books have a
// rare format, or lack a common one, takes minutes and says the same. Plain
// `format` would match single words, so "DjVu" would also find "Djvu XML".
const pdf = ['Text PDF', 'Image Container PDF', 'Additional Text PDF', 'Grayscale PDF'].map((name) => `format.raw:"${name}"`).join(' OR ');
const exceptions = {
  epub: 'format.raw:"EPUB"',
  daisy: 'format.raw:"Daisy"',
  noText: 'NOT format.raw:"DjVuTXT"',
  noPdf: `NOT (${pdf})`,
  noDjvu: 'NOT format.raw:"DjVu"',
};
export type Exceptions = Record<keyof typeof exceptions, string[]>;
async function formats([from, to]: [number, number], out: string) {
  const file = join(out, `${from}-${to}.formats.json.gz`);
  if (existsSync(file)) return;
  const result: Partial<Exceptions> = {};
  for (const [name, test] of Object.entries(exceptions)) {
    const ids: string[] = [];
    let cursor: string | undefined;
    let total: number | undefined;
    do {
      const data = await page({ q: `${query(from, to)} AND ${test}`, fields: 'identifier', count: '10000', ...(cursor && { cursor }) });
      total ??= data.total;
      for (const { identifier } of data.items) ids.push(identifier);
      cursor = data.cursor;
    } while (cursor);
    if (ids.length < total * 0.99) throw Error(`${from}-${to} ${name}: only ${ids.length} of ${total}`);
    result[name as keyof Exceptions] = ids;
  }
  writeFileSync(file, gzipSync(JSON.stringify(result)));
  console.log(
    `${from}-${to}  ` +
      Object.entries(result)
        .map(([name, ids]) => `${name} ${ids.length.toLocaleString('en-US')}`)
        .join(', '),
  );
}

async function range([from, to]: [number, number], out: string) {
  const file = join(out, `${from}-${to}.ndjson.gz`);
  if (existsSync(file)) return;
  const zip = createGzip({ level: 6 });
  const sink = createWriteStream(file + '.part');
  zip.pipe(sink);
  let cursor: string | undefined;
  let seen = 0;
  let total: number | undefined;
  do {
    const data = await page({ q: query(from, to), fields: FIELDS, count: '10000', ...(cursor && { cursor }) });
    total ??= data.total;
    for (const item of data.items) if (!zip.write(JSON.stringify(item) + '\n')) await once(zip, 'drain');
    seen += data.items.length;
    cursor = data.cursor;
    console.log(`${from}-${to}  ${seen.toLocaleString('en-US')} of ${total.toLocaleString('en-US')}`);
  } while (cursor);
  zip.end();
  await once(sink, 'close');
  // The index can change during a run. A clearly short answer is an error.
  if (seen < total * 0.99) throw Error(`${from}-${to}: only ${seen} of ${total}`);
  renameSync(file + '.part', file);
}

if (import.meta.main) {
  const out = resolve(process.argv[2] ?? 'local/catalogue/archive-org');
  mkdirSync(out, { recursive: true });
  const queue = [...RANGES];
  await Promise.all(
    Array.from({ length: WORKERS }, async () => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        await range(next, out);
        await formats(next, out);
      }
    }),
  );
}
