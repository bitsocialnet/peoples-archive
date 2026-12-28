// Turn the Internet Archive metadata into a catalogue/3 manifest and parts.
//
//   node catalogue/build.ts [indir] [outdir] [created]
//
// The same input and date give the same bytes, so anyone can check a build.
import { createHash } from 'node:crypto';
import { createReadStream, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { join, resolve } from 'node:path';
import { createGunzip, gunzipSync, gzipSync } from 'node:zlib';
import { CUTOFF } from './archive-org.ts';
import type { Exceptions, Item } from './archive-org.ts';
import { PART_ROWS, SCHEMA, encodePart, formatNames, readManifest, validBook } from './format.ts';
import type { Book, Format, Manifest, Part } from './format.ts';
import { author, clip, language, tidy, title } from './text.ts';
import type { Field } from './text.ts';

export { author, language, title };
const first = (v: Field): string | number => (typeof v === 'object' ? v[0] : v) ?? '';

// The archive's year is often that of the first volume of a series, or a
// placeholder, so a book from 1945 can be filed under 1663. Leave a book out
// when anything else in its record contradicts its year.
const later = Array.from({ length: 2030 - CUTOFF }, (_, i) => CUTOFF + 1 + i).join('|');
const mentions = new RegExp(`(?<!\\d)(?:${later})(?!\\d)`);
const endsWith = new RegExp(`(?:${later})[a-z]{0,4}$`, 'i');
export function misdated({ identifier, title, volume, creator, year }: Item): boolean {
  const all = (v: Field) => [v ?? ''].flat().join(' ; ');
  const born = [...all(creator).matchAll(/(?<!\d)(1[4-9]\d\d)\??\s*-/g)].map((m) => Number(m[1]));
  return (
    mentions.test(all(title)) ||
    mentions.test(all(volume)) ||
    // Identifiers made of a catalogue number, as in "b22011950", hold no year.
    (/^[a-z]{2}/i.test(identifier) && endsWith.test(identifier)) ||
    born.some((y) => y > Number(first(year)) - 5)
  );
}

// Which formats the torrent of an item holds, from the lists of exceptions.
export function formatsOf(lists: Exceptions): (id: string) => Format[] {
  const sets = Object.fromEntries(Object.entries(lists).map(([name, ids]) => [name, new Set(ids)])) as Record<keyof Exceptions, Set<string>>;
  const has: Partial<Record<Format, (id: string) => boolean>> = {
    epub: (id) => sets.epub.has(id),
    pdf: (id) => !sets.noPdf.has(id),
    text: (id) => !sets.noText.has(id),
    djvu: (id) => !sets.noDjvu.has(id),
    daisy: (id) => sets.daisy.has(id),
  };
  return (id) => formatNames.filter((name) => has[name]?.(id));
}

export function book(item: Item, formats: Format[]): Book {
  const year = Number(first(item.year));
  return {
    id: item.identifier,
    title: title(item.title),
    author: author(item.creator),
    volume: clip(tidy(item.volume), 40),
    year,
    language: language(item.language),
    btih: String(first(item.btih)).toLowerCase(),
    formats,
  };
}

// The parts and the manifest of a list, most used books first. The folder is written from scratch.
export function writeCatalogue(out: string, books: readonly Book[], about: Pick<Manifest, 'name' | 'about' | 'created' | 'rights'>): { parts: Part[]; manifest: string } {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const parts: Part[] = [];
  for (let i = 0; i < books.length; i += PART_ROWS) {
    const rows = books.slice(i, i + PART_ROWS);
    const data = gzipSync(encodePart(rows), { level: 9 });
    data[9] = 255; // The gzip header names the operating system. Leave it unknown.
    const sha256 = createHash('sha256').update(data).digest('hex');
    writeFileSync(join(out, sha256 + '.json.gz'), data);
    parts.push({ sha256, bytes: data.length, count: rows.length });
  }
  const manifest = JSON.stringify({ schema: SCHEMA, ...about, count: books.length, parts, covers: [], withdrawn: [] });
  readManifest(manifest);
  writeFileSync(join(out, 'manifest.json'), manifest);
  return { parts, manifest };
}

if (import.meta.main) {
  const input = resolve(process.argv[2] ?? 'local/catalogue/archive-org');
  const out = resolve(process.argv[3] ?? 'local/catalogue/build');
  const created = process.argv[4] ?? new Date().toISOString().slice(0, 10);
  const files = readdirSync(input)
    .filter((f) => f.endsWith('.ndjson.gz'))
    .sort();
  const books: { row: Book; used: number }[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  let doubtful = 0;
  for (const file of files) {
    const formats = formatsOf(JSON.parse(gunzipSync(readFileSync(join(input, file.replace('.ndjson.gz', '.formats.json.gz')))).toString()) as Exceptions);
    for await (const line of createInterface({
      input: createReadStream(join(input, file)).pipe(createGunzip()),
    })) {
      const item = JSON.parse(line) as Item;
      const row = book(item, formats(item.identifier));
      if (row.year > CUTOFF || !validBook(row) || seen.has(row.btih)) {
        skipped++;
        continue;
      }
      if (misdated(item)) {
        doubtful++;
        continue;
      }
      seen.add(row.btih);
      books.push({ row, used: Number(first(item.downloads)) || 0 });
    }
  }
  books.sort((a, b) => b.used - a.used || (a.row.id < b.row.id ? -1 : 1));
  const { parts, manifest } = writeCatalogue(
    out,
    books.map(({ row }) => row),
    {
      name: 'Internet Archive, up to ' + CUTOFF,
      about: 'Scanned books from archive.org.',
      created,
      rights: {
        basis: `Marked as not in copyright by the Internet Archive and dated ${CUTOFF} or earlier, with nothing in the record that contradicts the date.`,
        country: 'US',
        publishedUpTo: CUTOFF,
      },
    },
  );
  const size = parts.reduce((n, p) => n + p.bytes, 0);
  console.log(
    `${files.length} ranges · ${books.length.toLocaleString('en-US')} books · ${doubtful} with doubtful dates left out · ${skipped} unusable · ${parts.length} parts · ${(size / 1e6).toFixed(1)} MB · manifest ${createHash('sha256').update(manifest).digest('hex')}`,
  );
  console.log(readFileSync(join(out, 'manifest.json')).length, 'byte manifest');
}
