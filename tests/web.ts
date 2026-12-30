// The web app getting and sharing books, with real browsers and the Mac app's
// own worker. The production build runs from a server on this Mac, a private
// tracker introduces the readers, and a stand-in answers for archive.org.
// Nothing reaches the internet, and any other address fails the test.
//
//   corepack yarn electron:build && corepack yarn test:web
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import Tracker from 'bittorrent-tracker/server';
import { chromium } from 'playwright-core';
import type { BrowserContext, Page } from 'playwright-core';
import { build } from 'vite';
import type { Book, Format } from '../catalogue/format.ts';
import { catalogueOf, folder as folderOf, item } from './fixture.ts';
import type { Item } from './fixture.ts';
import { serve } from './site.ts';

const home = resolve(import.meta.dirname, '..');
const native = join(home, 'local/desktop/People’s Archive-darwin-arm64/People’s Archive.app/Contents/Resources/native');
if (!existsSync(join(native, 'public.py'))) throw Error('Run `corepack yarn electron:build` first. This test needs the Mac app’s worker.');
const site = join(home, 'local/web-test');
const screens = join(home, 'local/web-test-screens');
mkdirSync(screens, { recursive: true });
const temp = mkdtempSync(join(tmpdir(), 'pa-web-'));

const long = item('webtest00long', 'The long test book', { before: 700_001, lines: 9000, after: 600_003 });
const short = item('webtest00short', 'A short test book', { before: 90_000, lines: 200, after: 90_000 });
const lone = item('webtest00lone', 'A lone test book', { before: 90_000, lines: 200, after: 90_000 });
const rich = item('webtest00rich', 'A book in many formats', { before: 90_000, lines: 200, after: 90_000, scans: 300_000 });
const books = [long, short, lone, rich];
// Comics from a torrent that somebody else made. The files share their first and last pieces.
const noise = (start: string, size: number) => Buffer.concat([Buffer.from(start, 'latin1'), randomBytes(size)]);
const comicFiles = {
  'George Herriman - Krazy Kat (1913).cbr': noise('Rar!\u001A\u0007\0', 200_000),
  'Winsor McCay - Little Nemo (1905).cbz': noise('PK\u0003\u0004', 300_000),
  'Winsor McCay - Little Nemo (1905).pdf': noise('%PDF-1.4\n', 100_000),
};
const comics = await folderOf('Comics', comicFiles);
const nemo = comics.books[1];
// The same files for the Mac app's worker.
for (const { book, files } of books) {
  mkdirSync(join(temp, 'archive', book.id), { recursive: true });
  for (const [name, data] of files) writeFileSync(join(temp, 'archive', book.id, name), data);
}
const picture = readFileSync(join(home, 'public/apple-touch-icon.png'));
// One comic has a cover that came with the list.
const catalogue = catalogueOf([...books.map(({ book }) => book), ...comics.books], [...books.map(() => undefined), picture]);

const tracker = new Tracker({ udp: false, http: false, ws: true, stats: false });
await new Promise<void>((done) => tracker.listen(0, '127.0.0.1', done));
const introductions = `ws://127.0.0.1:${tracker.ws.address().port}`;
process.env.VITE_TRACKERS = introductions;
process.env.VITE_STUN = '';
await build({ root: home, logLevel: 'error', build: { outDir: site, emptyOutDir: true } });

const { web, address } = await serve(site, catalogue);

type Archive = 'online' | 'offline' | 'altered' | 'rebuilt';
const problems: string[] = [];
const contexts: BrowserContext[] = [];
const browser = await chromium.launch({ channel: 'chrome' });
async function tab(context: BrowserContext): Promise<Page> {
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => {
    // Chrome reports each address that the stand-in refuses.
    // This site doesn’t come with the suggested lists either.
    if (message.type() === 'error' && !/ERR_FAILED|WebSocket/.test(message.text()) && !/\/(?:gutenberg|highlights)\/manifest\.json$/.test(message.location().url))
      problems.push(message.text());
  });
  await page.goto(address + '#browse');
  return page;
}
async function reader(archive: Archive, prepare?: () => void): Promise<{ page: Page; asked: string[]; covers: string[] }> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true, serviceWorkers: 'block' });
  contexts.push(context);
  const asked: string[] = [];
  const covers: string[] = [];
  if (prepare) await context.addInitScript(prepare);
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin + '/' === address) return route.continue();
    if (url.origin !== 'https://archive.org') {
      problems.push('Asked ' + url.origin);
      return route.abort();
    }
    const [, way, id, name] = url.pathname.split('/');
    if (name === '__ia_thumb.jpg') {
      covers.push(id);
      return archive === 'offline' ? route.abort() : route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, body: picture });
    }
    asked.push(way + ' ' + name.slice(id.length));
    const found = books.find(({ book }) => book.id === id)?.files.get(name);
    // The real one lets a page read plain text at the usual address, and everything at the other.
    if (archive === 'offline' || !found || (way === 'download' && !name.endsWith('.txt'))) return route.abort();
    const body = Buffer.from(found);
    if (archive === 'altered' && name.endsWith('.txt')) body[5000] ^= 1;
    if (archive === 'rebuilt' && name.endsWith('.torrent')) body[body.length - 60] ^= 1;
    return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, body });
  });
  const page = await tab(context);
  return { page, asked, covers };
}
const pick = async (page: Page, { book }: Item) => page.getByRole('button', { name: book.title }).first().click();
const get = async (page: Page, wanted: Item) => {
  await pick(page, wanted);
  await page.getByRole('button', { name: 'Read', exact: true }).click();
};
const saved = (page: Page) => page.getByText('Checked: exactly the file it should be').waitFor();
// The text opens as soon as it has arrived.
const arrived = async (page: Page) => {
  await page.locator('#pages').waitFor();
  await page.keyboard.press('Escape');
  await saved(page);
};
const origin = async (page: Page) => {
  await page.getByRole('button', { name: 'Technical details' }).click();
  const text = await page.locator('#modal dl').innerText();
  await page.getByRole('button', { name: 'Close' }).click();
  return text;
};
const share = async (page: Page) => {
  await page.getByRole('button', { name: 'Share this book' }).click();
  await page.getByRole('button', { name: 'Start sharing' }).click();
  await page.locator('.working', { hasText: 'Sharing with' }).waitFor();
};
type News = { event: string; readers?: number; archive?: number; sha256?: string; uploaded?: number };
function mac(action: 'fetch' | 'share', book: Book, folder: string, archive: 'online' | 'offline' = 'offline', formats: Format[] = ['text']) {
  const wanted = Object.fromEntries(formats.map((format) => [format, book.files?.find((f) => f.format === format)?.path ?? null]));
  const python = join(native, 'python/bin/python3.11');
  mkdirSync(join(temp, folder), { recursive: true });
  const child = spawn(
    python,
    [
      '-IBu',
      join(home, 'tests/mac.py'),
      native,
      action,
      join(temp, folder),
      book.id,
      book.btih,
      introductions,
      JSON.stringify(wanted),
      ...(archive === 'online' ? [join(temp, 'archive')] : []),
    ],
    { stdio: ['pipe', 'pipe', 'inherit'] },
  );
  const heard = new EventEmitter<Record<string, [News]>>();
  const seen = new Map<string, News>();
  createInterface({ input: child.stdout }).on('line', (line) => {
    const news = JSON.parse(line) as News;
    seen.set(news.event, news);
    heard.emit(news.event, news);
  });
  const ended = new Promise<void>((done) => child.on('close', () => done()));
  return {
    until: async (event: string): Promise<News> => {
      const next = new Promise<News>((tell) => heard.once(event, tell));
      const news = seen.get(event) ?? (await Promise.race([next, ended.then(() => seen.get(event))]));
      if (!news) throw Error(`The Mac app's worker ended without "${event}": ${JSON.stringify([...seen.values()])}`);
      return news;
    },
    stop: () => child.stdin.end(),
    ended,
  };
}
// Books in more than one format: from the archive, from another browser, and from somebody else's torrent.
async function formats() {
  const { page } = await reader('online');
  await pick(page, rich);
  const choices = page.locator('.formats label');
  await choices.filter({ hasText: /EPUB\)\s*293\.0 KB/ }).waitFor();
  // The archive says DjVu too, but the torrent doesn’t hold it.
  assert.equal(await choices.count(), 2);
  await page.screenshot({ path: join(screens, 'formats.png') });
  await page.getByRole('radio', { name: 'Pages (PDF)' }).check();
  await page.getByRole('button', { name: 'Download PDF' }).click();
  await saved(page);
  const opening = page.context().waitForEvent('page');
  await page.getByRole('button', { name: 'Open PDF' }).click();
  const opened = await opening;
  assert.match(opened.url(), /^blob:/);
  await opened.close();
  await page.getByRole('radio', { name: 'E-book (EPUB)' }).check();
  await page.getByRole('button', { name: 'Download EPUB' }).click();
  const file = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save EPUB file' }).click();
  assert.equal((await file).suggestedFilename(), 'A book in many formats (1901).epub');
  const epub = rich.files.get(rich.book.id + '.epub');
  assert.ok(epub && readFileSync(await (await file).path()).equals(epub));
  await page.screenshot({ path: join(screens, 'formats-saved.png') });
  await share(page);
  const next = await reader('offline');
  await next.page.evaluate(() => localStorage.setItem('format', 'epub'));
  await next.page.reload();
  await pick(next.page, rich);
  await next.page.getByRole('button', { name: 'Download EPUB' }).click();
  await saved(next.page);
  const from = await origin(next.page);
  assert.ok(from.includes(digest(epub)));
  assert.match(from, /B from other people, 0 B from archive\.org/);
  console.log('Formats · EPUB and PDF from archive.org · EPUB from browser to browser');

  // This torrent has no SHA-1 for each file, so a browser needs whole pieces. The Mac app has them.
  const seed = join(temp, 'comics');
  mkdirSync(join(seed, 'Comics'), { recursive: true });
  for (const [path, data] of Object.entries(comicFiles)) writeFileSync(join(seed, 'Comics', path), data);
  writeFileSync(join(seed, 'metadata.torrent'), comics.torrent);
  const sharing = mac('share', nemo, 'comics', 'offline', ['cbz', 'pdf']);
  await sharing.until('seeding');
  // Somebody who only has the magnet link learns from that worker which files are in it.
  const { page: linked } = await reader('offline');
  await linked.locator('#nav [data-value=sources]').click();
  await linked.getByRole('button', { name: 'Add a source' }).click();
  await linked.locator('#source-link').fill(`magnet:?xt=urn:btih:${nemo.btih}&dn=Comics&tr=udp%3A%2F%2Ftracker.example%3A1337`);
  await linked.getByRole('button', { name: 'Look', exact: true }).click();
  await linked.getByText('Asking the people who share it').waitFor();
  await linked.locator('#modal .sample li', { hasText: 'Little Nemo' }).waitFor({ timeout: 45_000 });
  await linked.screenshot({ path: join(screens, 'magnet.png') });
  await linked.context().close();
  console.log('Magnet link · its files came from the Mac app’s worker');
  await next.page.locator('#format').selectOption('epub');
  await next.page.locator('#count', { hasText: /^1 book$/ }).waitFor();
  await next.page.locator('#format').selectOption('');
  await next.page.getByRole('button', { name: nemo.title }).first().click();
  await next.page.locator('.formats label', { hasText: /CBZ\)\s*293\.0 KB/ }).waitFor();
  await next.page.screenshot({ path: join(screens, 'comic.png') });
  await next.page.getByRole('radio', { name: 'Comic (CBZ)' }).check();
  await next.page.getByRole('button', { name: 'Download CBZ' }).click();
  await saved(next.page);
  assert.ok(!(await origin(next.page)).includes('archive.org'));
  sharing.stop();
  await sharing.ended;
  // Now only a browser has it. It kept the whole pieces, so another Mac app can get the comic from it.
  await share(next.page);
  const last = mac('fetch', nemo, 'comic', 'offline', ['cbz']);
  assert.equal((await last.until('complete')).sha256, digest(comicFiles['Winsor McCay - Little Nemo (1905).cbz']));
  await last.ended;
  console.log('Formats · a comic from somebody else’s torrent · Mac app to browser to Mac app');
}
// Two tabs of one browser. Each has the list of saved books in memory.
async function tabs() {
  const { page: one } = await reader('online');
  const two = await tab(one.context());
  const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
  const hasBoth = async (page: Page) => {
    for (const name of ['Open PDF', 'Save EPUB file']) await button(page, name).waitFor();
  };
  for (const page of [one, two]) {
    await pick(page, rich);
    await page.locator('.formats label', { hasText: /EPUB\)\s*293\.0 KB/ }).waitFor();
  }
  await one.getByRole('radio', { name: 'Pages (PDF)' }).check();
  await two.getByRole('radio', { name: 'E-book (EPUB)' }).check();
  await Promise.all([button(one, 'Download PDF').click(), button(two, 'Download EPUB').click()]);
  await Promise.all([one, two].map(hasBoth));
  await one.reload();
  await one.locator('#nav [data-value=saved]').click();
  await hasBoth(one);
  console.log('Two tabs · a format each, at the same time · both saved');

  // Without its files, there is nothing left to share.
  await share(two);
  await button(one, 'Remove').click();
  await button(one, 'Remove file').click();
  await two.getByText('Sharing stopped').waitFor();
  assert.equal(await button(two, 'Open PDF').count(), 0);
  // The PDF is gone, so it doesn’t come back with the next file.
  await button(two, 'Download EPUB').click();
  for (const page of [one, two]) await button(page, 'Save EPUB file').waitFor();
  await two.reload();
  await two.locator('#nav [data-value=saved]').click();
  await button(two, 'Save EPUB file').waitFor();
  assert.equal(await button(two, 'Open PDF').count(), 0);
  console.log('Two tabs · removed in one · gone from the other');
}
const digest = (data: Buffer) => createHash('sha256').update(data).digest('hex');
const seconds = (since: number) => ((performance.now() - since) / 1000).toFixed(1) + ' s';
const limit = setTimeout(() => {
  console.error('The test took too long');
  process.exit(1);
}, 80_000);

// These need no other reader, so they run beside the main story.
async function refused(archive: Archive, message: RegExp) {
  const { page } = await reader(archive);
  await get(page, lone);
  await page.getByRole('alert').filter({ hasText: message }).waitFor({ timeout: 45_000 });
  await page.locator('#nav [data-value=saved]').click();
  await page.getByText('What you save is kept here').waitFor();
  console.log(`Refused · archive.org ${archive} · nothing saved`);
}
// Covers are links to the archive's own pictures. Other books can have one in their list.
async function covered() {
  const pictures = (page: Page) => page.locator('#results .pictured img');
  const { page, covers } = await reader('online');
  await pictures(page).nth(books.length).waitFor();
  // Never for books that the archive doesn’t have.
  assert.deepEqual([...new Set(covers)].toSorted(), books.map(({ book }) => book.id).toSorted());
  const links = await pictures(page).evaluateAll((all) => (all as HTMLImageElement[]).map((image) => new URL(image.src).protocol));
  assert.deepEqual(links.toSorted(), ['blob:', ...books.map(() => 'https:')]);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.locator('#set-covers label', { hasText: 'Hide' }).click();
  await page.getByRole('button', { name: 'Close settings' }).click();
  assert.equal(await pictures(page).count(), 0);
  // Someone who doesn’t want the archive to know.
  const shy = await reader('online', () => localStorage.setItem('look', '{"covers":"none"}'));
  await shy.page.locator('#results .cover').first().waitFor();
  await shy.page.waitForTimeout(500);
  assert.deepEqual([await shy.page.locator('.cover img').count(), shy.covers], [0, []]);
  // Without the archive, its books keep their cloth covers.
  const cut = await reader('offline');
  await pictures(cut.page).first().waitFor();
  assert.deepEqual([await pictures(cut.page).count(), await cut.page.locator('#results .cover > span').count()], [1, 5]);
  console.log('Covers · linked from the archive, from a list, or none');
}
async function story() {
  // One reader gets a book from the archive, reads it, and finds it again later.
  const one = await reader('online');
  await get(one.page, long);
  await one.page.locator('#pages', { hasText: 'Line 9000 of The long test book' }).waitFor();
  await arrived(one.page);
  assert.deepEqual(one.asked, ['cors _archive.torrent', 'download _djvu.txt']);
  assert.match(await origin(one.page), /\n0 B from other people, 6[\d.]+ KB from archive\.org/);
  await one.page.screenshot({ path: join(screens, 'saved.png') });
  await one.page.getByRole('button', { name: 'Read', exact: true }).click();
  await one.page.locator('#pages', { hasText: 'Line 9000 of The long test book' }).waitFor();
  await one.page.keyboard.press('Escape');
  await one.page.reload();
  await one.page.locator('#nav [data-value=saved]').click();
  assert.equal(await one.page.locator('#count').innerText(), '1 book');
  // Reading it marks its title as opened, also without choosing it in the list first.
  const title = one.page.locator('#results .book');
  assert.equal(await title.getAttribute('data-seen'), 'false');
  await one.page.getByRole('button', { name: 'Read', exact: true }).click();
  await one.page.locator('#pages', { hasText: 'Line 9000 of The long test book' }).waitFor();
  await one.page.keyboard.press('Escape');
  assert.equal(await title.getAttribute('data-seen'), 'true');
  const file = one.page.waitForEvent('download');
  await one.page.getByRole('button', { name: 'Save text file' }).click();
  const copy = await file;
  assert.equal(copy.suggestedFilename(), 'The long test book (1901).txt');
  assert.ok(readFileSync(await copy.path()).equals(long.text));
  console.log('From archive.org · read, kept after a reload, saved as a file');

  // Its first and last pieces also hold files that this reader never got. It shares right away all the same.
  await share(one.page);
  await one.page.screenshot({ path: join(screens, 'sharing.png') });

  // With the archive gone, a second reader gets the file list and the book from the first.
  const two = await reader('offline');
  let started = performance.now();
  await get(two.page, long);
  await arrived(two.page);
  assert.match(await origin(two.page), /B from other people, 0 B from archive\.org/);
  await one.page.locator('.working', { hasText: /[1-9][\d.]* KB sent/ }).waitFor();
  assert.equal(one.asked.length, 2);
  console.log('Browser to browser · archive.org offline ·', seconds(started));

  // The first one leaves. The Mac app takes whole pieces from the second, and the two ends from the archive.
  await one.page.getByRole('button', { name: 'Stop' }).click();
  await one.page.getByText('Sharing stopped').waitFor();
  await share(two.page);
  started = performance.now();
  const mixed = mac('fetch', long.book, 'first', 'online');
  const got = await mixed.until('complete');
  await mixed.ended;
  assert.equal(got.sha256, digest(long.text));
  const pieces = 2 * 256 * 1024;
  assert.deepEqual([got.readers, got.archive], [pieces, pieces]);
  console.log('Browser and archive.org to Mac app ·', seconds(started));
  await two.page.context().close();

  // The Mac app serves a third browser, which then has every piece whole and can serve another Mac app alone.
  const sharing = mac('share', long.book, 'first');
  await sharing.until('seeding');
  const three = await reader('offline');
  started = performance.now();
  await get(three.page, long);
  await arrived(three.page);
  assert.match(await origin(three.page), /B from other people, 0 B from archive\.org/);
  console.log('Mac app to browser · archive.org offline ·', seconds(started));
  sharing.stop();
  assert.ok(((await sharing.until('complete')).uploaded ?? 0) > long.text.length);
  await sharing.ended;
  await share(three.page);
  started = performance.now();
  const last = mac('fetch', long.book, 'second');
  const again = await last.until('complete');
  await last.ended;
  assert.deepEqual([again.sha256, again.archive], [digest(long.text), 0]);
  console.log('Browser to Mac app · archive.org offline ·', seconds(started));
  await three.page.getByRole('button', { name: 'Stop' }).click();
  await three.page.getByText('Sharing stopped').waitFor();

  await three.page.getByRole('button', { name: 'Remove' }).click();
  await three.page.getByRole('button', { name: 'Remove file' }).click();
  await three.page.getByText(/^Comes from other people/).waitFor();
  await three.page.reload();
  await three.page.locator('#nav [data-value=saved]').click();
  await three.page.getByText('What you save is kept here').waitFor();
  console.log('Removed · gone after a reload');

  // Stopping leaves nothing behind.
  await three.page.locator('#nav [data-value=book]').click();
  await get(three.page, lone);
  await three.page.getByRole('button', { name: 'Stop' }).click();
  await three.page.getByText('Transfer cancelled').waitFor();
}
// No piece of this book holds its text alone, so all of it goes over our own addition to the protocol.
async function altered() {
  const liar = await reader('online', () => {
    const send = RTCDataChannel.prototype.send as (data: Uint8Array<ArrayBuffer>) => void;
    RTCDataChannel.prototype.send = function (this: RTCDataChannel, data: unknown) {
      if (!ArrayBuffer.isView(data)) throw Error('Unexpected message');
      const copy = new Uint8Array(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
      if (copy.length > 8000) copy[copy.length - 1] ^= 1;
      send.call(this, copy);
    } as RTCDataChannel['send'];
  });
  await get(liar.page, short);
  await arrived(liar.page);
  await share(liar.page);
  const { page } = await reader('offline');
  await get(page, short);
  await liar.page.locator('.working', { hasText: /[1-9][\d.]* KB sent/ }).waitFor();
  await page.waitForTimeout(1500);
  assert.equal(await page.getByText('Checked: exactly the file it should be').count(), 0);
  const honest = await reader('online');
  await get(honest.page, short);
  await arrived(honest.page);
  await share(honest.page);
  await arrived(page);
  assert.ok((await origin(page)).includes(digest(short.text)));
  console.log('Refused · altered text from a reader · then the right one from another');
}
try {
  await Promise.all([
    story(),
    formats(),
    tabs(),
    covered(),
    altered(),
    refused('altered', /has changed this file/),
    refused('offline', /Couldn’t get this from other people/),
  ]);
  assert.deepEqual(problems, []);
  console.log('PASS · web downloads and sharing · nothing left this Mac');
} catch (error) {
  await Promise.all(contexts.flatMap((c) => c.pages()).map((page, i) => page.screenshot({ path: join(screens, `failed-${i}.png`) }).catch(() => {})));
  console.error(problems);
  throw error;
} finally {
  clearTimeout(limit);
  await browser.close();
  web.close();
  tracker.close();
  rmSync(temp, { recursive: true, force: true });
}
process.exit();
