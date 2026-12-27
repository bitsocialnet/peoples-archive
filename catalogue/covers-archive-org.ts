// Adds small covers of the most used books to a catalogue that build.ts made,
// so that the first pages people see need nothing from archive.org.
//
//   node catalogue/covers-archive-org.ts [count] [folder]
//
// It fetches the archive's own thumbnails, a few at a time, and makes them
// smaller with Chrome. Each picture is kept in local/catalogue/covers, so an
// interrupted run continues where it stopped.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { chromium } from 'playwright-core';
import { packsOf } from '../indexers/make.ts';
import { SAMPLE, hasNotice, imageType, isWhitePage } from './covers.ts';
import { PART_ROWS, decodePart, readManifest } from './format.ts';

const AT_ONCE = 4;
const WIDTH = 180;
const QUALITY = 0.72;
const count = Number(process.argv[2] ?? 3000);
const folder = resolve(process.argv[3] ?? 'local/catalogue/build');
const kept = resolve('local/catalogue/covers');
mkdirSync(kept, { recursive: true });
if (!Number.isSafeInteger(count) || count < 0) throw Error('How many covers?');

const manifest = readManifest(readFileSync(join(folder, 'manifest.json'), 'utf8'));
const items: string[] = [];
for (const { sha256, count: rows } of manifest.parts) {
  if (items.length >= Math.min(count, PART_ROWS)) break;
  const text = gunzipSync(readFileSync(join(folder, sha256 + '.json.gz'))).toString('utf8');
  items.push(...decodePart(text, rows).map(({ id }) => id));
}
// Row numbers follow the parts, so covers stay inside the first one.
items.length = Math.min(items.length, count, PART_ROWS);

const fileFor = (id: string) => join(kept, id + '.webp');
const queue = items.filter((id) => !hasNotice(id) && !existsSync(fileFor(id)));
let without = 0;
if (queue.length) {
  console.log(`Fetching ${queue.length.toLocaleString('en')} covers from archive.org`);
  const browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage();
  const shrink = (data: Buffer, type: string) =>
    page.evaluate(
      async ([source, width, quality, side]) => {
        const picture = await createImageBitmap(await (await fetch(source)).blob());
        const canvas = new OffscreenCanvas(width, Math.min(Math.round((picture.height / picture.width) * width), width * 2));
        canvas.getContext('2d')?.drawImage(picture, 0, 0, canvas.width, canvas.height);
        const sample = new OffscreenCanvas(side, side).getContext('2d');
        sample?.drawImage(picture, 0, 0, side, side);
        const small = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/webp', quality })).arrayBuffer());
        return { image: btoa(String.fromCharCode(...small)), pixels: [...(sample?.getImageData(0, 0, side, side).data ?? [])] };
      },
      [`data:${type};base64,${data.toString('base64')}`, WIDTH, QUALITY, SAMPLE] as const,
    );
  const fetchOne = async (id: string) => {
    for (let attempt = 1; attempt <= 3; attempt++) {
      const reply = await fetch(`https://archive.org/cors/${id}/__ia_thumb.jpg`, { signal: AbortSignal.timeout(30_000) }).catch(() => undefined);
      if (reply?.ok) {
        const data = Buffer.from(await reply.arrayBuffer());
        const type = imageType(data);
        // An empty file means that there is nothing to try again for.
        const small = type && (await shrink(data, type));
        writeFileSync(fileFor(id), small && !isWhitePage(Uint8ClampedArray.from(small.pixels)) ? Buffer.from(small.image, 'base64') : '');
        return;
      }
      await reply?.body?.cancel();
      if (reply?.status === 404) {
        writeFileSync(fileFor(id), '');
        return;
      }
      await new Promise((done) => setTimeout(done, 2000 * attempt));
    }
    without++;
  };
  let done = 0;
  const total = queue.length;
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
        await fetchOne(id);
        if (++done % 100 === 0) console.log(`${done} of ${total}`);
      }
    }),
  );
  await browser.close();
}

for (const name of readdirSync(folder)) if (name.endsWith('.covers')) rmSync(join(folder, name));
const { packs, files } = packsOf(items.map((id) => (!hasNotice(id) && existsSync(fileFor(id)) ? readFileSync(fileFor(id)) : undefined)));
for (const { sha256, data } of files) writeFileSync(join(folder, sha256 + '.covers'), data);
const next = JSON.stringify({ ...manifest, covers: packs });
readManifest(next);
writeFileSync(join(folder, 'manifest.json'), next);
const megabytes = packs.reduce((n, { bytes }) => n + bytes, 0) / 1e6;
console.log(
  `${packs.length} packs for the first ${items.length.toLocaleString('en')} books, ${megabytes.toFixed(1)} MB${without ? `. ${without} could not be fetched; run this again for those` : ''}`,
);
