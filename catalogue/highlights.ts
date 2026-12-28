// A few well-known works of every kind, so that each page of the app has something to open.
// The Internet Archive keeps them all. Metadata only. No file is downloaded, only the torrents that list them.
//
//   node catalogue/highlights.ts [outdir] [created]
//
// Somebody checked every one of these by hand. Each is in the public domain in the United States in 2026:
//   papers and films published up to 1930,
//   recordings published up to 1925,
//   works of the United States government, such as NASA's,
//   photographs of paintings that are out of copyright, and
//   programs whose authors gave up their rights.
import { createHash } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fromArchive } from '../indexers/archive.ts';
import { listOf } from '../indexers/make.ts';
import type { Book } from './format.ts';

// The archive's own titles are often file names, so these are the ones on the works.
type Pick = [id: string, title: string, author: string, year: number];
const picks: Pick[] = [
  ['jstor-1646406', 'Time, Space, and Gravitation', 'Albert Einstein', 1920],
  ['EDIS-SRP-0192-13', 'Prelude in C sharp minor', 'Sergei Rachmaninoff', 1919],
  ['TripDown1905', 'A Trip Down Market Street Before the Fire', 'Miles Brothers', 1906],
  ['GPN-2001-000009', 'Earthrise', 'William Anders, NASA', 1968],
  ['github.com-chrislgarry-Apollo-11_-_2025-08-07_19-45-50', 'Apollo 11 guidance computer', 'MIT Instrumentation Laboratory', 1969],
  ['jstor-1321160', 'The Right to Privacy', 'Samuel D. Warren, Louis D. Brandeis', 1890],
  ['MamieSmithHerJazzHounds', 'Crazy Blues', 'Mamie Smith and Her Jazz Hounds', 1920],
  ['0053_Great_Train_Robbery_The', 'The Great Train Robbery', 'Edwin S. Porter', 1903],
  ['mma_wheat_field_with_cypresses_436535', 'Wheat Field with Cypresses', 'Vincent van Gogh', 1889],
  ['github.com-nothings-stb_-_2025-05-26_12-14-09', 'stb libraries', 'Sean Barrett', 2025],
  ['jstor-1412107', '“General Intelligence,” Objectively Determined and Measured', 'Charles Spearman', 1904],
  ['EDIS-SRP-0197-06', 'Ride of the Valkyries', 'American Symphony Orchestra', 1921],
  ['gov.archives.arc.45017', 'The Eagle Has Landed: The Flight of Apollo 11', 'NASA', 1969],
  ['GPN-2002-000128', 'The First Flight', 'John T. Daniels', 1903],
  ['golgotha-textures.tar', 'Golgotha source code', 'Crack dot Com', 1998],
  ['jstor-1009474', 'The Study of the Negro Problems', 'W. E. B. Du Bois', 1898],
  ['EDIS-SRP-0194-15', 'Alexander’s Ragtime Band', 'Billy Murray', 1911],
  ['6007_Trip_to_the_Moon_A_08_38_20_04', 'A Trip to the Moon', 'Georges Méliès', 1902],
  ['mma_the_harvesters_435809', 'The Harvesters', 'Pieter Bruegel the Elder', 1565],
  ['jstor-1882952', 'Why Is Economics Not an Evolutionary Science?', 'Thorstein Veblen', 1898],
  ['EDIS-SRP-0195-06', 'Hallelujah Chorus', 'Oratorio Chorus', 1916],
  ['TheRiver_201503', 'The River', 'Pare Lorentz', 1937],
  ['GPN-2001-000014', 'Bootprint on the Moon', 'Buzz Aldrin, NASA', 1969],
  ['jstor-20022495', 'The Principle of Relativity, and Non-Newtonian Mechanics', 'Gilbert N. Lewis, Richard C. Tolman', 1909],
  ['EDIS-SRP-0196-01', 'Swing Low, Sweet Chariot', 'The Southern Four', 1921],
  ['Gertie', 'Gertie the Dinosaur', 'Winsor McCay', 1914],
  ['mma_young_woman_with_a_water_pitcher_437881', 'Young Woman with a Water Pitcher', 'Johannes Vermeer', 1662],
  ['jstor-27899577', 'What Pragmatism Is', 'Charles S. Peirce', 1905],
  ['EDIS-SRP-0158-01', 'My South Polar Expedition', 'Ernest Shackleton', 1910],
  ['gov.archives.arc.13595', 'The Plow That Broke the Plains', 'Pare Lorentz', 1936],
  ['mma_washington_crossing_the_delaware_11417', 'Washington Crossing the Delaware', 'Emanuel Leutze', 1851],
  ['jstor-2375619', 'Is Life Worth Living?', 'William James', 1895],
  ['starsstrp1906', 'The Stars and Stripes Forever', 'Sousa’s Band', 1906],
  ['Irwin-RiceKiss', 'The Kiss', 'Edison Manufacturing Company', 1896],
  ['GPN-2001-000013', 'Buzz Aldrin on the Moon', 'Neil Armstrong, NASA', 1969],
  ['EDIS-SRP-0194-13', 'Semper Fidelis', 'United States Marine Band', 1909],
];

async function checked([id, title, author, year]: Pick): Promise<Book | string> {
  try {
    return { ...(await fromArchive(id)), title, author, year };
  } catch (error) {
    return `${id}: ${(error as Error).message}`;
  }
}

const out = resolve(process.argv[2] ?? 'local/catalogue/highlights');
const created = process.argv[3] ?? new Date().toISOString().slice(0, 10);
const found: (Book | string)[] = [];
for (let i = 0; i < picks.length; i += 6) found.push(...(await Promise.all(picks.slice(i, i + 6).map(checked))));
const missing = found.filter((f) => typeof f === 'string');
if (missing.length) throw Error(`Left out nothing, so nothing was written.\n${missing.join('\n')}`);
const { manifest, parts } = listOf(
  found.filter((f) => typeof f !== 'string'),
  {
    name: 'Public domain highlights',
    about: 'A few well-known papers, recordings, films, pictures and programs. In the public domain in the United States.',
    created,
    withdrawn: [],
  },
);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const { sha256, data } of parts) writeFileSync(join(out, sha256 + '.json.gz'), data);
writeFileSync(join(out, 'manifest.json'), manifest);
console.log(`${found.length} works · manifest ${createHash('sha256').update(manifest).digest('hex')}`);
