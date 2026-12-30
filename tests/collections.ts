// Every way to add a collection in the web app, downloading a copy of one, sharing one, and the topics
// page with its technical settings. Chrome runs the real build, and stand-ins answer for other sites.
//
//   corepack yarn test:collections
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join, normalize, resolve } from 'node:path';
import * as playwright from 'playwright-core';
import { build } from 'vite';
import { writeShardedCollection } from '../catalogue/shards.ts';
import { torrentOf } from '../indexers/make.ts';
import { catalogueOf, item } from './fixture.ts';
import { types } from './site.ts';

const home = resolve(import.meta.dirname, '..');
const screens = join(home, 'local/web-test-screens');
mkdirSync(screens, { recursive: true });
const temp = mkdtempSync(join(tmpdir(), 'pa-collections-'));
const limit = setTimeout(() => {
  console.error('The collections test took too long');
  process.exit(1);
}, 100_000);

const books = [item('dirtest00one', 'Frankenstein', { before: 20, lines: 20, after: 20 })];
const list = catalogueOf(books.map(({ book }) => book));

process.env.VITE_TRACKERS = '';
const out = join(temp, 'site');
await build({ root: home, mode: 'bare', logLevel: 'error', build: { outDir: out, emptyOutDir: true } });
mkdirSync(join(out, 'catalogue'));
for (const [file, data] of list) writeFileSync(join(out, 'catalogue', file), data);
// The list that the app suggests, in place of the real one.
mkdirSync(join(out, 'catalogue/gutenberg'));
const gutenberg = catalogueOf([item('moonstone00gut', 'The Moonstone', { before: 20, lines: 20, after: 20 }).book], [], 'Project Gutenberg');
for (const [file, data] of gutenberg) writeFileSync(join(out, 'catalogue/gutenberg', file), data);
// And one of every kind of file, whose only film is in a part that the web app doesn't load by itself.
const made = (id: string, title: string) => item(id, title, { before: 20, lines: 20, after: 20 }).book;
const everything = catalogueOf(
  [
    ...Array.from({ length: 18 }, (_, i) => made('volume000' + i, 'Volume ' + (i + 1))),
    { ...made('moonfilm00', 'Moon Film'), kind: 'film', formats: ['mp4'] },
    { ...made('moonsong00', 'Moon Song'), kind: 'music', formats: ['mp3'] },
    made('moonbook00', 'Moon Book'),
  ],
  [],
  'Everything',
  3,
);
mkdirSync(join(out, 'catalogue/highlights'));
for (const [file, data] of everything) writeFileSync(join(out, 'catalogue/highlights', file), data);

const server = createServer(({ url = '/' }, response) => {
  const path = decodeURIComponent(normalize(new URL(url, 'http://localhost').pathname));
  const name = path === '/' ? 'index.html' : path.slice(1);
  const file = join(out, name);
  if (!existsSync(file)) {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream', connection: 'close' }).end(readFileSync(file));
});
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
const { port } = server.address() as AddressInfo;
const baseUrl = `http://127.0.0.1:${port}/`;

const browser = await playwright.chromium.launch({ channel: 'chrome' });
const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, acceptDownloads: true });
const page = await context.newPage();
const consoleErrors: string[] = [];
page.on('pageerror', (err) => consoleErrors.push(err.message));

const press = (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' }).click();
const row = (name: string) => page.locator('.collection', { hasText: name });
const close = async () => {
  await page.locator('#modal button[aria-label="Close"]').click();
  await page.locator('#modal').waitFor({ state: 'hidden' });
};
const shot = (name: string) => page.screenshot({ path: join(screens, `collections-${name}.png`) });
// Waits until the browser has written a setting down, with these words in it.
const savedAs = (tab: playwright.Page, name: string, words = '') =>
  tab.waitForFunction(
    ([setting, part]) =>
      new Promise<boolean>((done) => {
        const opening = indexedDB.open('library');
        opening.onsuccess = () => {
          const asked = opening.result.transaction('settings').objectStore('settings').get(setting);
          asked.onsuccess = () => {
            opening.result.close();
            done(typeof asked.result === 'string' && asked.result.includes(part));
          };
        };
      }),
    [name, words],
  );
const finds = async (typed: string, title: string) => {
  await page.locator('#query').fill(typed);
  await page.locator('#results .book', { hasText: title }).first().waitFor();
};
// Words that a reader shouldn’t have to know. They may only show up after a click on the technical details.
const jargon = /BSIP|ERC-?\d|soulbound|MintPass|CPASS|gossipsub|IPFS|SHA-?256|\bslots?\b|\bshards?\b|\bindexers?\b|\bdirector(?:y|ies)\b|\bmanifest\b|namespace/i;
const plain = async (where: string) => assert.doesNotMatch(await page.locator('body').innerText(), jargon, where);

// A list of books in three folders of one site, and a site with lists of its own.
const open = 'https://books.example/';
const shardDir = join(temp, 'oa-shards');
const paper = (n: number, title: string, author: string, language: string) => ({
  id: 'arxiv:2501.0000' + n,
  title,
  author,
  volume: '',
  year: 2025,
  language,
  btih: '',
  formats: ['pdf' as const],
  files: [{ format: 'pdf' as const, path: `arxiv/${title}.pdf`, bytes: 0, url: `https://arxiv.org/pdf/2501.0000${n}.pdf` }],
  ...(n === 1 && { doi: '10.48550/arXiv.2501.00001' }),
});
writeShardedCollection(shardDir, [paper(1, 'Distributed Open Libraries', 'Ada Lovelace', 'eng'), paper(2, 'Bibliothèques Ouvertes', 'Émilie du Châtelet', 'fre')], {
  name: 'Open Papers',
  about: 'Preprints that anyone may read',
  created: '2026-12-27',
  rights: null,
  strategy: 'language',
});
const opds = JSON.stringify({
  publications: [
    {
      metadata: { identifier: 'urn:openstax:calc1', title: 'Calculus Volume 1', author: [{ name: 'Gilbert Strang' }], language: 'en', published: '2024-01-01' },
      links: [{ rel: 'http://opds-spec.org/acquisition/open-access', href: open + 'calc1.pdf', type: 'application/pdf' }],
    },
  ],
});
// A torrent site with an RSS feed, which gets longer during the test.
const comic = async (name: string) => {
  async function* pages() {
    yield Buffer.from(name.padEnd(18));
  }
  return torrentOf(name, [{ path: name + '.cbz', bytes: 18 }], pages(), []);
};
const torrents = new Map([['Action Comics', await comic('Action Comics')]]);
const rss = () =>
  `<rss version="2.0"><channel><title>Comics &amp; Zines</title>${[...torrents.keys()].map((name) => `<item><title>${name}</title><link>${open}torrents/${encodeURIComponent(name)}.torrent</link></item>`).join('')}</channel></rss>`;
await context.route(open + '**', async (route) => {
  const path = new URL(route.request().url()).pathname.slice(1);
  const full = join(shardDir, path.replace(/^papers\//, ''));
  const torrent = torrents.get(decodeURIComponent(path).replace(/^torrents\/|\.torrent$/g, ''));
  const body =
    path === 'feed.json'
      ? opds
      : path === 'rss'
        ? rss()
        : torrent
          ? torrent
          : path.startsWith('papers/') && existsSync(full) && statSync(full).isFile()
            ? readFileSync(full)
            : undefined;
  return body
    ? route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, body })
    : route.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' } });
});

try {
  page.setDefaultTimeout(15_000);
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  await page.locator('.home').waitFor();
  await plain('home');
  await shot('home');
  await page.locator('#nav [data-value=sources]').click();
  await page.getByRole('heading', { name: 'Sources', level: 1 }).waitFor();
  await plain('sources');

  // The suggestion takes one click.
  await row('Project Gutenberg').getByRole('button', { name: 'Add Project Gutenberg' }).click();
  await page.getByRole('switch', { name: 'Search Project Gutenberg' }).waitFor();
  await finds('moonstone', 'The Moonstone');
  // It stays when the site is gone, also for someone who only uses this one.
  const alone = await browser.newContext();
  const other = await alone.newPage();
  other.setDefaultTimeout(15_000);
  await other.goto(baseUrl + '#sources', { waitUntil: 'domcontentloaded' });
  await other.getByRole('switch', { name: 'Search Internet Archive' }).click();
  await other.getByRole('button', { name: 'Add Project Gutenberg' }).click();
  await other.locator('.collection', { hasText: 'Project Gutenberg' }).getByText('1 book', { exact: true }).waitFor();
  // Its books arrive a moment after its name, and then it is kept.
  await savedAs(other, 'catalogue-gutenberg');
  await alone.route('**/manifest.json', (route) => route.abort());
  await other.reload({ waitUntil: 'domcontentloaded' });
  await other.locator('.collection', { hasText: 'Project Gutenberg' }).getByText('1 book', { exact: true }).waitFor();
  // Without any source, the home page offers to add one.
  await alone.unroute('**/manifest.json');
  await other.reload({ waitUntil: 'domcontentloaded' });
  for (const name of ['Internet Archive', 'Project Gutenberg']) {
    await other.getByRole('button', { name: 'More about ' + name }).click();
    await other.getByRole('button', { name: 'Remove', exact: true }).click();
    await other.getByRole('button', { name: 'Remove source' }).click();
    await other.getByRole('switch', { name: 'Search ' + name }).waitFor({ state: 'detached' });
  }
  await other.getByRole('button', { name: 'People’s Archive, home' }).click();
  await other.locator('.home').getByRole('button', { name: 'Add a source', exact: true }).click();
  assert.equal(await other.getByLabel(/a link$/i).inputValue(), '');
  await alone.close();

  // Two tabs at once. Each shows what the other did, and neither undoes it. In the second round they
  // don't hear from each other, as when both save at the same moment, and still nothing gets lost.
  for (const hears of [true, false]) {
    const both = await browser.newContext();
    if (!hears) await both.addInitScript(() => Object.assign(BroadcastChannel.prototype, { postMessage: () => {} }));
    const [first, second] = [await both.newPage(), await both.newPage()];
    const uses = (tab: playwright.Page, name: string) => tab.getByRole('switch', { name: 'Search ' + name });
    for (const tab of [first, second]) {
      tab.setDefaultTimeout(15_000);
      await tab.goto(baseUrl + '#sources', { waitUntil: 'domcontentloaded' });
      await uses(tab, 'Internet Archive').waitFor();
    }
    const add = () => first.getByRole('button', { name: 'Add Project Gutenberg' }).click();
    if (hears) {
      await add();
      await uses(second, 'Project Gutenberg').waitFor();
      await uses(second, 'Internet Archive').click();
    } else {
      await uses(second, 'Internet Archive').click();
      await savedAs(second, 'lists', '"on":false');
      await add();
    }
    // The first one now shows both, whichever way it learned about the second.
    await first.getByRole('switch', { name: 'Search Internet Archive', checked: false }).waitFor();
    await savedAs(first, 'lists', '"key":"gutenberg"');
    await first.reload({ waitUntil: 'domcontentloaded' });
    await uses(first, 'Project Gutenberg').waitFor();
    await first.getByRole('switch', { name: 'Search Internet Archive', checked: false }).waitFor();
    // Whoever removes one also removes it from the other.
    if (hears) {
      await first.getByRole('button', { name: 'More about Project Gutenberg' }).click();
      await first.getByRole('button', { name: 'Remove', exact: true }).click();
      await first.getByRole('button', { name: 'Remove source' }).click();
      await uses(second, 'Project Gutenberg').waitFor({ state: 'detached' });
    }
    // A name that was confirmed and changed in one tab stays that way when the other confirms it too.
    if (!hears) {
      const identity = (tab: playwright.Page) => tab.locator('#me').click();
      const confirm = (tab: playwright.Page) => tab.getByRole('button', { name: 'I’ve saved it' }).click();
      await identity(first);
      await first.getByRole('button', { name: 'Continue without email' }).click();
      await first.locator('#modal input[name=name]').fill('Ada');
      await Promise.all([first.waitForEvent('download'), first.getByRole('button', { name: 'Make my name and save the key' }).click()]);
      await second.reload({ waitUntil: 'domcontentloaded' });
      await identity(second);
      await second.getByRole('button', { name: 'Finish saving your key' }).click();
      await confirm(first);
      await first.getByRole('button', { name: 'Change name' }).click();
      await first.locator('.profile-form input[name=name]').fill('Ada L.');
      await first.getByRole('button', { name: 'Save', exact: true }).click();
      await savedAs(first, 'me', 'Ada L.');
      await confirm(second);
      await second.locator('.profile-head h1', { hasText: 'Ada L.' }).waitFor();
      await savedAs(second, 'me', 'Ada L.');
    }
    await both.close();
  }
  console.log('Two tabs · each keeps what the other did, also when both save at once');

  // On a phone, every page says who made this and what it runs on.
  const phone = await browser.newContext({ viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true });
  const small = await phone.newPage();
  small.setDefaultTimeout(15_000);
  await small.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  await small.locator('.home').waitFor();
  const credited = async (where: string) => {
    const credits = small.locator('.credits:visible');
    assert.equal(await credits.count(), 1, where);
    await credits.scrollIntoViewIfNeeded();
    assert.match(await credits.innerText(), /Powered by\s+Bitsocial\s+and\s+BitTorrent/, where);
    // In sight, with nothing on top of it and nothing cut off.
    await credits.getByText('Report a bug').click({ trial: true });
    await credits.getByText('BitTorrent').click({ trial: true });
    assert.ok(await small.evaluate(() => document.documentElement.scrollWidth <= innerWidth), where);
  };
  await credited('home');
  for (const name of ['saved', 'sources', 'forum', 'browse']) {
    await small.locator(`#nav [data-value=${name}]`).click();
    await small
      .locator(name === 'browse' ? '#results .book' : 'h1:visible')
      .first()
      .waitFor();
    await credited(name);
    if (name === 'forum') await small.screenshot({ path: join(screens, 'forum-phone.png') });
  }
  await small.goto(baseUrl + '#about', { waitUntil: 'domcontentloaded' });
  await small.getByRole('heading', { name: 'About People’s Archive', level: 1 }).waitFor();
  await credited('about');
  await small.goto(baseUrl + '#faq', { waitUntil: 'domcontentloaded' });
  await small.getByRole('heading', { name: 'Frequently asked questions', level: 1 }).waitFor();
  await credited('faq');
  await small.locator('#nav [data-value=browse]').click();
  await small.locator('#results .book').first().waitFor();
  await small.screenshot({ path: join(screens, 'collections-phone.png') });
  await small.locator('#results .book').first().click();
  await small.getByRole('button', { name: 'Back to results' }).waitFor();
  await credited('a book');
  await phone.close();
  console.log('Phone · every page says what it is powered by');

  // A report goes to whoever can do something about it.
  const reported = async (title: string, words: string) => {
    await page.locator('#results .book', { hasText: title }).first().click();
    await press('Report a problem');
    await page.locator('#modal').getByText(words).waitFor();
    await close();
  };
  await reported('The Moonstone', 'comes from the Project Gutenberg source');

  // A link that leads nowhere, then one to a folder with two parts.
  await page.locator('#nav [data-value=sources]').click();
  await press('Add a source');
  await plain('add a source');
  await page.getByLabel(/a link$/i).fill(open + 'nothing.json');
  await press('Look');
  await page.getByRole('alert').filter({ hasText: 'There is nothing at that link.' }).waitFor();
  await page.getByLabel(/a link$/i).fill(open + 'papers/');
  await press('Look');
  await page.getByRole('heading', { name: 'Open Papers' }).waitFor();
  assert.equal(await page.locator('.choices input:checked').count(), 2);
  await shot('found');
  await press('Add 2 files');
  await page.getByText('2 files are now part of your search.').waitFor();
  await press('See what’s in it');
  await page.locator('#results .book').first().waitFor();
  await finds('10.48550/arXiv.2501.00001', 'Distributed Open Libraries');
  await reported('Distributed Open Libraries', 'at books.example');

  // A list of books on somebody’s site, one book from a link, and a file.
  await page.locator('#nav [data-value=sources]').click();
  await press('Add a source');
  await page.getByLabel(/a link$/i).fill('books.example/feed.json');
  await press('Look');
  await page.getByText('Calculus Volume 1').waitFor();
  await page.getByLabel('Name of the source').fill('Textbooks');
  await press('Add 1 book');
  await page.getByText('1 file is now part of your search.').waitFor();
  await close();
  await press('Add a source');
  await page.getByLabel(/a link$/i).fill(open + 'The_Time-Machine.epub');
  await press('Look');
  assert.equal(await page.getByLabel('Title').inputValue(), 'The Time Machine');
  await page.getByLabel('Author').fill('H. G. Wells');
  await page.getByLabel('Year').fill('1895');
  assert.equal(await page.getByLabel('Put it in').locator('option:checked').innerText(), 'Textbooks');
  await press('Add 1 book');
  await page.getByText('1 file is now part of your search.').waitFor();
  await close();
  await press('Add a source');
  await page
    .locator('#modal input[type=file]')
    .first()
    .setInputFiles({ name: 'my-old_books.json', mimeType: 'application/json', buffer: Buffer.from(opds.replaceAll('Calculus', 'Algebra')) });
  await page.getByText('Algebra Volume 1').waitFor();
  await page.getByLabel('Put it in').selectOption({ label: 'A new source' });
  assert.equal(await page.getByLabel('Name of the source').inputValue(), 'My old books');
  await press('Add 1 book');
  await page.getByText('1 file is now part of your search.').waitFor();
  await press('See what’s in it');
  await reported('Algebra Volume 1', 'which only you have');
  // Inside one source the search says so, and leads out of it.
  await page.getByPlaceholder('Search in My old books').fill('time machine wells');
  await press('Search all your sources');
  await page.locator('#results .book', { hasText: 'The Time Machine' }).first().waitFor();
  // A recording has a page of its own, away from the books.
  await page.locator('#nav [data-value=sources]').click();
  await press('Add a source');
  await page.getByLabel(/a link$/i).fill(open + 'Maple_Leaf_Rag.mp3');
  await press('Look');
  await page.getByLabel('Artist').fill('Scott Joplin');
  await page.getByLabel('Put it in').selectOption({ label: 'A new source' });
  await page.getByLabel('Name of the source').fill('Rags');
  await press('Add 1 recording');
  await close();
  await page.locator('#nav [data-value=film]').click();
  await page.getByRole('heading', { name: 'No films yet' }).waitFor();
  await page.locator('#nav [data-value=music]').click();
  await page.locator('#results .book', { hasText: 'Maple Leaf Rag' }).waitFor();
  assert.equal(await page.locator('#results .book').count(), 1);
  await page.locator('#nav [data-value=book]').click();
  await page.locator('#results .book', { hasText: 'The Time Machine' }).first().waitFor();
  assert.equal(await page.locator('#results .book', { hasText: 'Maple Leaf Rag' }).count(), 0);
  // An RSS feed becomes a source that grows with it. Its link can be personal, so it only shows with the technical details.
  await page.locator('#nav [data-value=sources]').click();
  assert.equal(await page.getByText('Follows an RSS feed').count(), 0);
  await press('Add a source');
  await page.getByLabel(/a link$/i).fill('books.example/rss?key=secret');
  await press('Look');
  await page.getByText('New files in the feed are added by themselves while the app is open.').waitFor();
  assert.equal(await page.getByLabel('Name of the source').inputValue(), 'Comics & Zines');
  assert.equal(await page.getByLabel('Put it in').count(), 0);
  await shot('feed');
  await press('Add 1 book');
  await page.getByText('1 file is now part of your search.').waitFor();
  await close();
  await row('Comics & Zines').getByText('Follows an RSS feed').waitFor();
  await row('Comics & Zines').getByText('1 book', { exact: true }).waitFor();
  torrents.set('Detective Comics', await comic('Detective Comics'));
  await press(/^Check for new/);
  await row('Comics & Zines').getByText('2 books', { exact: true }).waitFor();
  assert.doesNotMatch(await page.locator('body').innerText(), /secret/);
  await finds('detective comics', 'Detective Comics');
  await page.locator('#nav [data-value=sources]').click();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await row('Comics & Zines').getByText('2 books', { exact: true }).waitFor();
  // What sources are, for whoever asks.
  assert.equal(await page.getByRole('heading', { name: 'What is a source?' }).count(), 0);
  await press('How it works');
  await page.getByRole('heading', { name: 'What is a source?' }).waitFor();
  await plain('how it works');
  await shot('how');
  const usual = page.viewportSize();
  await page.setViewportSize({ width: 360, height: 780 });
  await page.waitForTimeout(700);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing sticks out on a phone');
  await shot('how-phone');
  if (usual) await page.setViewportSize(usual);
  await press('How it works');
  await page.getByRole('heading', { name: 'What is a source?' }).waitFor({ state: 'detached' });
  await row('Comics & Zines').getByRole('button', { name: 'More about Comics & Zines' }).click();
  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  await page.getByText('it may only have its newest files').waitFor();
  await press('Remove source');
  await page.getByRole('switch', { name: 'Search Comics & Zines' }).waitFor({ state: 'detached' });
  console.log('An RSS feed · a source that grows with it, and How it works');
  await page.locator('#nav [data-value=book]').click();
  // A phone with the top menu: every page can be reached, and settings stay on the first line.
  const wide = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 844 });
  const menu = async (name: string) => {
    await page.locator('#settings:visible, #settings-top:visible').first().click();
    await page.getByRole('radio', { name, exact: true }).check();
    await press('Close settings');
  };
  await menu('Top bar');
  const line = async (id: string) => (await page.locator(id).boundingBox())!;
  const [brand, nav, settings] = [await line('#brand'), await line('#nav'), await line('#settings')];
  assert.ok(nav.x >= 0 && nav.x + nav.width <= 391, 'the pages are cut off');
  assert.ok(settings.y < brand.y + brand.height && nav.y >= brand.y + brand.height, 'the settings slipped to another line');
  await page.locator('#nav [data-value=forum]').click();
  await page.getByRole('heading', { name: 'Forum', exact: true }).waitFor();
  await menu('Sidebar');
  if (wide) await page.setViewportSize(wide);
  // The small menu opens into the big one with numbers, and back.
  const count = page.locator('#nav [data-value=music] small');
  assert.ok(!(await count.isVisible()));
  await press('Bigger menu, with numbers');
  assert.equal(await count.innerText(), '1');
  await press('Smaller menu');
  assert.ok(!(await count.isVisible()));
  // The name is the only logo: large on the home page, and small everywhere else.
  const names = page.locator('.wordmark:visible');
  assert.equal(await names.count(), 1);
  await press('People’s Archive, home');
  await page.locator('.hero .wordmark').waitFor();
  assert.equal(await names.count(), 1);
  // A file that was opened looks like a visited link, until the app is opened again.
  await page.locator('#nav [data-value=music]').click();
  const rag = page.locator('#results .book', { hasText: 'Maple Leaf Rag' });
  const colour = () => rag.locator('strong').evaluate((node) => getComputedStyle(node).color);
  const before = await colour();
  await rag.click();
  assert.notEqual(await colour(), before);
  // None of it needs a name, and all of it survives a reload.
  await page.goto(baseUrl + '#sources');
  await page.reload();
  await row('My old books').getByText('1 book', { exact: true }).waitFor();
  await row('Textbooks').getByText('2 books', { exact: true }).waitFor();
  await row('Rags').getByText('1 recording', { exact: true }).waitFor();
  await shot('page');
  await plain('sources with more in them');
  console.log('Added a suggestion, a folder, a list, one book and a file · all kept after a reload');

  // A copy of a whole collection, which can be put on any website.
  await row('Internet Archive').getByRole('button', { name: 'More about Internet Archive' }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), press('Download a copy')]);
  const zipPath = join(temp, 'copy.zip');
  await download.saveAs(zipPath);
  const unpack = join(temp, 'copy');
  mkdirSync(unpack);
  execFileSync('/usr/bin/unzip', ['-q', zipPath, '-d', unpack]);
  const copied = readdirSync(unpack);
  assert.ok(copied.includes('manifest.json') && copied.includes('how-to-mirror.txt') && copied.some((f) => f.endsWith('.part')), copied.join());
  await row('Internet Archive').getByText('Saved a copy with 1 book.').waitFor();
  await row('Internet Archive').getByRole('button', { name: 'More about Internet Archive' }).click();
  await press('Technical details');
  await row('Internet Archive').getByText('Comes from').waitFor();
  await press('Hide technical details');

  // Sharing is the first thing that needs a name.
  await row('My old books').getByRole('button', { name: 'More about My old books' }).click();
  await press('Share with others');
  await press('Sign up or log in');
  await page.locator('#modal h2', { hasText: 'Sign up' }).waitFor();
  await plain('sign up');
  // Closed by mistake, it keeps what was typed. Text selected past its edge doesn't close it.
  const name = page.locator('#modal input[name=name]');
  const beside = async () => {
    await page.mouse.click(5, 400);
    await page.locator('#modal').waitFor({ state: 'hidden' });
  };
  await name.fill('Closed by mistake');
  await page.locator('#modal input[name=password]').fill('not a real one');
  const box = await name.boundingBox();
  assert(box);
  await page.mouse.move(box.x + 60, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(5, 400);
  await page.mouse.up();
  assert(await page.locator('#modal').isVisible());
  await beside();
  await page.goto(baseUrl + '#profile');
  await press('Sign up');
  assert.equal(await name.inputValue(), '');
  await name.fill('Ada');
  await page.locator('#modal input[name=password]').fill('not a real one');
  await beside();
  await press('Sign up');
  assert.equal(await name.inputValue(), 'Ada');
  assert.equal(await page.locator('#modal input[name=password]').inputValue(), 'not a real one');
  await beside();
  await page.goto(baseUrl + '#sources');
  await row('My old books').getByRole('button', { name: 'More about My old books' }).click();
  await press('Share with others');
  await press('Sign up or log in');
  assert.equal(await name.inputValue(), '');
  await press('Continue without email');
  await page.locator('#modal input[name=name]').fill('Test Reader');
  const [keyDownload] = await Promise.all([page.waitForEvent('download'), press('Make my name and save the key')]);
  await keyDownload.path();
  await press('I’ve saved it');
  await page.locator('#modal').waitFor({ state: 'hidden' });
  await row('My old books').getByRole('button', { name: 'More about My old books' }).click();
  await press('Share with others');
  assert.equal(await page.getByLabel('Name').inputValue(), 'My old books');
  await page.getByLabel('Community address').waitFor();
  await shot('share');
  await plain('share');
  await close();
  await row('My old books').getByRole('button', { name: 'More about My old books' }).click();
  await press('Remove');
  await press('Remove source');
  await row('My old books').waitFor({ state: 'detached' });
  console.log('Downloaded a copy, made a name to share one, and removed one');

  // About and FAQ pages are plain, readable, and reachable directly.
  await page.goto(baseUrl + '#about');
  await page.getByRole('heading', { name: 'About People’s Archive', level: 1 }).waitFor();
  await plain('about');
  await shot('about');
  await page.goto(baseUrl + '#faq');
  await page.getByRole('heading', { name: 'Frequently asked questions', level: 1 }).waitFor();
  await plain('faq');
  await shot('faq');

  // Forum sections show all 10 open sections plainly, with technical controls behind a click.
  await page.goto(baseUrl + '#sources');
  assert.equal(await page.getByRole('heading', { name: 'Community-ranked sections' }).count(), 0);
  await page.goto(baseUrl + '#forum');
  await page.getByRole('heading', { name: 'Forum', level: 1 }).waitFor();
  await plain('forum');
  for (const code of ['books', 'research', 'music', 'film', 'images', 'software', 'sources', 'preservation', 'requests', 'meta']) {
    await page.locator(`.topic-card[data-code=${code}]`).waitFor();
  }
  await shot('forum-sections');
  await page.getByText('Technical settings').click();
  const keyA = '12D3KooW' + 'A'.repeat(44);
  const keyB = '12D3KooW' + 'B'.repeat(44);
  const snapshot = JSON.stringify({
    schemaVersion: 1,
    revision: 2,
    directoryCode: 'books',
    communities: [
      { address: 'classics-hub.bso', publicKey: keyA, score: 12, addedAt: 1000 },
      { address: 'open-shelf.bso', publicKey: keyB, score: 5, addedAt: 1100 },
    ],
  });
  await page.getByRole('button', { name: 'Import snapshot' }).first().click();
  await page.locator('#modal textarea').fill(snapshot);
  await page.locator('#modal button.primary').click();
  // Configure Curator Pass and verify custom section source add/remove.
  await page.locator('.pass-card', { hasText: 'It isn’t on sale yet.' }).getByRole('button', { name: 'See how it works' }).click();
  await page.getByRole('heading', { name: /^People.s Archive Curator Pass$/ }).waitFor();
  assert.equal(await page.locator('.pass-sections > li').count(), 10);
  await plain('pass');
  await shot('forum-pass');
  await page.getByText('Technical settings').click();
  await page.getByLabel('Contract address (ERC-5192)').fill('0x13d41d6B8EA5C86096bb7a94C3557FCF184491b9');
  await press('Save pass settings');
  await page.getByText('Saved Curator Pass settings.').waitFor();
  await page.locator('.pass-page').getByRole('button', { name: 'Vote', exact: true }).first().waitFor();
  await page.locator('.forum-tabs button', { hasText: 'Sections' }).click();
  await page.getByText('Technical settings').click();
  await press('Add a section list');
  await page.getByLabel('Source name').fill('Science Archive Coop');
  await page.getByLabel('Namespace').fill('sci-coop');
  await page.getByLabel('Address of the folder').fill('https://coop.example/dirs/');
  await page.locator('#modal button.primary').click();
  await page.locator('.dir-sources li', { hasText: 'Science Archive Coop' }).getByRole('button', { name: 'Remove' }).click();
  await page.locator('.dir-sources li', { hasText: 'Science Archive Coop' }).waitFor({ state: 'detached' });

  // Open the /books/ section detail view and verify ranked competing communities + Vote button.
  await page.locator('.forum-section-row[data-code=books] button').click();
  const books_ = page.locator('.forum-competing .topic-card[data-code=books]');
  await books_.locator('.ranking li', { hasText: 'classics-hub.bso' }).waitFor();
  assert.match(await books_.locator('.ranking li').first().innerText(), /^1\s+classics-hub\.bso/);
  await books_.getByRole('button', { name: 'Vote', exact: true }).waitFor();
  await books_.getByText('Technical details').click();
  await books_.getByText(/bitsocial-votes\/bafyrei/).waitFor();
  await shot('forum-section');

  // Verify dark mode contrast on Forum and About.
  await page.locator('#settings').click();
  await page.getByRole('radio', { name: 'Dark', exact: true }).check();
  await press('Close settings');
  await shot('forum-dark');
  await page.goto(baseUrl + '#about');
  await page.getByRole('heading', { name: 'About People’s Archive', level: 1 }).waitFor();
  await shot('about-dark');
  await page.locator('#settings').click();
  await page.getByRole('radio', { name: 'Match system', exact: true }).check();
  await press('Close settings');

  // Now the Sources page also surfaces the ranked section.
  await page.locator('#nav [data-value=sources]').click();
  await page.getByRole('heading', { name: 'Community-ranked sections' }).waitFor();
  console.log('Forum · 10 sections, ranking, voting only with a pass, custom section source, About & FAQ');

  // Somebody new, with a collection of every kind of file.
  const fresh = await (await browser.newContext({ viewport: { width: 1280, height: 860 } })).newPage();
  fresh.on('pageerror', (err) => consoleErrors.push(err.message));
  const click = (name: string | RegExp) => fresh.getByRole('button', { name }).click();
  await fresh.goto(baseUrl + '#film');
  await fresh.getByRole('heading', { name: 'No films yet' }).waitFor();
  await click('Add “Everything” (21 files)');
  // Its film has not loaded, so nobody can say that there is none.
  await fresh.getByRole('heading', { name: 'No films so far' }).waitFor();
  await click(/^Search all 22 files/);
  await fresh.locator('#results .book', { hasText: 'Moon Film' }).waitFor();
  // The arrows move between rows of covers.
  await fresh.locator('#nav [data-value=book]').click();
  await fresh.locator('#results .tile').nth(1).click();
  const chosen = async () => (await fresh.locator('#results .tile[aria-pressed=true]').boundingBox())!;
  const first = await chosen();
  await fresh.keyboard.press('ArrowDown');
  const below = await chosen();
  assert.ok(below.y > first.y && Math.abs(below.x - first.x) < 2, 'the arrow didn’t go down a row');
  await fresh.keyboard.press('ArrowUp');
  assert.equal((await chosen()).x, first.x);
  // A search in one source and one kind of file leads to every kind, and stays in the source.
  await fresh.locator('#nav [data-value=sources]').click();
  await fresh
    .locator('.collection', { hasText: 'Everything' })
    .getByRole('button', { name: /^See 21 files/ })
    .click();
  await fresh.locator('#query').fill('moon');
  await fresh.locator('#results .book').nth(2).waitFor();
  await fresh.setViewportSize({ width: 390, height: 844 });
  await fresh.locator('.kinds [data-value=film]').click();
  await click('See all 3 files');
  await fresh.getByRole('heading', { name: 'Everything' }).waitFor();
  await fresh.locator('#results .book').nth(2).waitFor();
  assert.equal(await fresh.locator('#results .book').count(), 3);
  // In a low window, the wide menu scrolls down to the settings.
  await fresh.setViewportSize({ width: 900, height: 420 });
  await click('Bigger menu, with numbers');
  await fresh.locator('#nav').hover();
  await fresh.mouse.wheel(0, 2000);
  await fresh.waitForFunction(() => document.getElementById('settings')!.getBoundingClientRect().bottom <= innerHeight);
  console.log('Every kind of file · found once it has loaded, with the arrows, and in a low window');

  assert.deepEqual(consoleErrors, [], 'No uncaught page errors');
  console.log('PASS · collections and topics');
} catch (error) {
  await shot('failed').catch(() => {});
  console.error(consoleErrors);
  throw error;
} finally {
  clearTimeout(limit);
  await browser.close();
  await new Promise<void>((done) => {
    server.close(() => done());
    server.closeAllConnections();
  });
  rmSync(temp, { recursive: true, force: true });
}
