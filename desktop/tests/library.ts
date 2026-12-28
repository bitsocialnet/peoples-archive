// The packaged app with its built-in catalogue, through visible controls.
//
//   node desktop/tests/library.ts             search, filters and layouts, offline
//   node desktop/tests/library.ts --network   also gets one public-domain book of
//                                              about 300 KB from archive.org or readers
//
// It never shares anything.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import { readManifest } from '../../catalogue/format.ts';
import type { Manifest } from '../../catalogue/format.ts';
import { app, buttons, desktop, overflowing, resize } from './client.ts';
import type { Session } from './client.ts';

const manifest = JSON.parse(readFileSync(join(app, 'Contents/Resources/catalogue/manifest.json'), 'utf8')) as Manifest;
const everything = manifest.count.toLocaleString('en-US') + ' books';
const profile = mkdtempSync(join(realpathSync(tmpdir()), 'pa-library-'));
const btih = '91e127c5341f6ca17909ac475f40533782edf335';
const folder = join(profile, 'library/items', btih);
const number = (text: string) => Number(text.replace(/\D/g, ''));

async function covers(page: Page, which: 'Show' | 'Hide') {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.locator('#set-covers label', { hasText: which }).click();
  await page.getByRole('button', { name: 'Close settings' }).click();
}
async function browse(session: Session) {
  const { page, capture } = session;
  const started = Date.now();
  const search = page.locator('#query');
  const count = page.locator('#count');
  const books = page.locator('#results .book');
  const settled = (text: string | RegExp) => count.filter({ hasText: text instanceof RegExp ? text : new RegExp('^' + text + '$') }).waitFor();
  // The app opens on the home page. A search there leads to the list.
  await page.locator('.card').first().waitFor();
  console.log('Home page after', Date.now() - started, 'ms');
  // Nothing asks archive.org for covers until the last part.
  await covers(page, 'Hide');
  await page.locator('#home-query').fill('dictionary');
  await page.keyboard.press('Enter');
  await books.first().waitFor();
  // Usable before the whole catalogue has loaded.
  await search.fill('dictionary');
  await settled(/^[\d,]+ books$/);
  await search.fill('');
  await page.getByText(everything + '.').waitFor({ timeout: 60000 });
  await settled(everything);
  console.log(everything, 'after', ((Date.now() - started) / 1000).toFixed(1), 's');
  await capture('library');

  await search.fill('mary shelley frankenst');
  await settled(/^[1-9]\d? books?$/);
  assert.match((await books.first().getAttribute('aria-label')) ?? '', /Frankenstein.*Shelley/i);
  assert.equal(await page.locator('.people').count(), 0, 'no made-up readers');
  await capture('library-search');
  await search.fill('zzzz qqqq');
  await page.getByText('No matches', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Clear search and filters' }).click();
  await settled(everything);

  // More books load on the way down.
  const before = await books.count();
  await page.locator('#results').evaluate((n) => n.scrollTo(0, n.scrollHeight));
  await page.waitForFunction((n) => document.querySelectorAll('#results .book').length > n, before);

  await page.locator('#sort').selectOption('old');
  await books
    .first()
    .filter({ hasText: /1[4-6]\d\d/ })
    .waitFor();
  await page.locator('#sort').selectOption('grouped');

  for (const [label, view] of [
    ['Table', 'table'],
    ['Conversation', 'conversation'],
    ['Shelves', 'shelves'],
    ['List with filters', 'list'],
  ]) {
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.locator('.layouts .pick', { hasText: label }).click();
    await page.getByRole('button', { name: 'Close settings' }).click();
    assert.equal(await page.locator('#view').getAttribute('data-view'), view);
    for (const width of [970, 1240]) {
      await resize(session, width, 814);
      assert.deepEqual(await overflowing(page, ['detail', 'results', 'facets', 'toolbar']), [], view + ' at ' + width);
    }
    await capture('library-' + view);
  }
  // Filters in the list, with their counts.
  const french = page.locator('#facets label', { hasText: 'French' });
  const early = page.locator('#facets label', { hasText: 'Before 1800' });
  await french.waitFor();
  const expected = number(await french.locator('small').innerText());
  const inEveryLanguage = await early.locator('small').innerText();
  await french.locator('input').check();
  await settled(expected.toLocaleString('en-US') + ' books');
  // The other filters' counts follow the books.
  await early.locator('small').filter({ hasNotText: inEveryLanguage }).waitFor();
  const both = number(await early.locator('small').innerText());
  await early.locator('input').check();
  await settled(both.toLocaleString('en-US') + ' books');
  assert.ok(both > 0 && both < expected);
  console.log('Five layouts at two sizes · French', expected, '· French before 1800', both);

  await page.locator('#nav [data-value=collections]').click();
  await page.getByRole('button', { name: 'More about Internet Archive' }).click();
  await page.getByRole('button', { name: 'Technical details' }).click();
  await page.getByText(/books up to 1930/).waitFor();
  await capture('library-source');
  // The app carries the website, and puts it together for whoever wants to host it.
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'See how' }).click();
  await session.client.evaluate(({ dialog, shell }, into) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [into] });
    shell.showItemInFolder = () => {};
  }, profile);
  await page.getByRole('button', { name: 'Save the site' }).click();
  await page.getByText('Saved. The guide is inside').waitFor({ timeout: 30000 });
  await capture('library-keep');
  const site = join(profile, 'peoples-archive');
  const { files } = JSON.parse(readFileSync(join(site, 'files.json'), 'utf8')) as { files: string[] };
  const listed = [...manifest.parts.map((p) => p.sha256 + '.part'), 'manifest.json'];
  const gutenberg = join(app, 'Contents/Resources/catalogue/gutenberg/manifest.json');
  const parts = existsSync(gutenberg) ? readManifest(readFileSync(gutenberg, 'utf8')).parts : [];
  const suggested = parts.length ? ['gutenberg', 'gutenberg/manifest.json', ...parts.map((p) => `gutenberg/${p.sha256}.part`)] : [];
  assert.deepEqual(readdirSync(join(site, 'catalogue'), { recursive: true }).toSorted(), [...listed, ...suggested].toSorted());
  for (const file of files) assert.ok(readFileSync(join(site, file)).length, file);
  console.log('Saved the website ·', files.length, 'files and the list of books');
  // A folder of the reader's own books. A file that has the torrent's name already stays as it is.
  const shelf = join(profile, 'My shelf');
  mkdirSync(shelf);
  for (const book of ['Jane Austen - Emma (1815).txt', 'Mary Shelley - Mathilda (1959).txt']) writeFileSync(join(shelf, book), book.repeat(50));
  writeFileSync(shelf + '.torrent', 'somebody else’s');
  await session.client.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [path] });
  }, shelf);
  await page.locator('#nav [data-value=collections]').click();
  await page.getByRole('button', { name: 'Add a collection' }).first().click();
  await page.getByRole('button', { name: 'Choose a folder of books' }).click();
  await page.getByRole('button', { name: 'Add 2 books' }).click();
  await page.getByText('open “My shelf 2.torrent” in a BitTorrent app').waitFor();
  assert.equal(readFileSync(shelf + '.torrent', 'utf8'), 'somebody else’s');
  assert.ok(readFileSync(shelf + ' 2.torrent').includes('Emma'));
  await capture('library-folder');
  await page.getByRole('button', { name: 'See the books' }).click();
  await settled('2 books');
  console.log('Added a folder of books, and kept the file next to it');
  // The home page leads to one period, and to one book.
  await page.getByRole('button', { name: 'People’s Archive, home' }).click();
  const [first, name] = [page.locator('.share').first(), page.locator('.card strong').first()];
  // The first count over every book takes a few seconds. After that it is kept.
  await first.locator('b', { hasText: /\d/ }).waitFor();
  const older = number(await first.locator('b').innerText());
  await capture('library-home');
  await first.click();
  await settled(older.toLocaleString('en-US') + ' books');
  await page.getByRole('button', { name: 'People’s Archive, home' }).click();
  const title = await name.innerText();
  await name.click();
  assert.equal(await page.locator('#detail h2').innerText(), title);
  await page.getByRole('button', { name: 'Back to results' }).click();
  await page.locator('#nav [data-value=browse]').click();
}

async function download({ page, capture }: Session) {
  const button = buttons(page);
  await page.locator('#query').fill('huckleberry');
  await page
    .locator('#results .book', { hasText: /huckleberry/i })
    .first()
    .waitFor();
  assert.equal(await page.locator('.cover img').count(), 0);
  await covers(page, 'Show');
  await page.locator('#results .pictured img').first().waitFor({ timeout: 30000 });
  await capture('library-covers');
  await page.locator('#query').fill('rays of the eastern star');
  await page
    .locator('#count')
    .filter({ hasText: /^1 book$/ })
    .waitFor();
  await page.locator('#results .book').first().click();
  // The sizes come from the archive’s torrent.
  await page.locator('.formats label', { hasText: /PDF\)\s*[\d.]+ KB/ }).waitFor({ timeout: 30000 });
  console.log('Formats ·', (await page.locator('.formats label').allInnerTexts()).map((text) => text.replaceAll('\n', ' ')).join(' · '));
  await capture('library-formats');
  // The text arrives, and then opens by itself.
  await button('Read').click();
  await page.locator('#body-start').waitFor({ timeout: 60000 });
  await button('Library').click();
  await page.getByRole('radio', { name: 'Pages (PDF)' }).check();
  await button('Download PDF').click();
  await button('Open PDF').waitFor({ timeout: 60000 });
  await capture('library-saved');
  const { files, book } = JSON.parse(readFileSync(join(folder, 'receipt.json'), 'utf8')) as { files: Record<'pdf' | 'text', { sha256: string }>; book: { btih: string } };
  assert.equal(book.btih, btih);
  // The digests recorded when this torrent was first checked by hand.
  assert.equal(files.pdf.sha256, '6f738cd6f7c50952181c5e9f4609aeb4b322d4df98734eb678e9ad353ded880b');
  assert.equal(files.text.sha256, 'db4ab3a01bffe3f8e1996c58308846c7f5626505ac6d6bb6f1505d768724e132');
  assert.deepEqual(readdirSync(join(profile, 'library')).sort(), ['books', 'items', 'lists.json', 'parts']);
  await button('Technical details').click();
  await page.getByText(btih).waitFor();
  await button('Close').click();
  await button('Share book').click();
  await page
    .getByText(/They can see your IP address/)
    .last()
    .waitFor();
  await button('Close').click();
  console.log('Text and PDF of a 1901 book · both match their known digests');
}

async function reopened({ client, page, capture }: Session) {
  const button = buttons(page);
  const opened = () => client.evaluate(() => process.env.OPENED_PATH ?? '');
  await client.evaluate(({ shell }) => {
    shell.openPath = (path) => {
      process.env.OPENED_PATH = path;
      return Promise.resolve('');
    };
  });
  await page.locator('#nav [data-value=saved]').click();
  assert.equal(await page.locator('#facets label', { hasText: 'Internet Archive' }).locator('small').innerText(), '1');
  await page.locator('#results .book').click();
  await button('Read').click();
  await page.locator('#body-start').waitFor();
  assert.match(await page.locator('#body-start').innerText(), /Eastern Star/i);
  await capture('library-reading');
  await button('Library').click();
  await button('Open PDF').click();
  await page.waitForTimeout(500);
  const path = await opened();
  assert.ok(path.startsWith(folder) && path.endsWith('.pdf'), path);
  // Not every Mac has a program for every format.
  await client.evaluate(({ shell }) => {
    shell.openPath = () => Promise.resolve('No application');
  });
  await button('Open PDF').click();
  await page.getByText('No app for this format').waitFor();
  await button('Close').click();
  await client.evaluate(({ shell }) => {
    shell.openPath = (file) => {
      process.env.OPENED_PATH = file;
      return Promise.resolve('');
    };
  });
  // One changed byte is enough to refuse the file.
  const bytes = readFileSync(path);
  bytes[1000] ^= 1;
  writeFileSync(path, bytes);
  await client.evaluate(() => {
    process.env.OPENED_PATH = '';
  });
  await button('Open PDF').click();
  await page.getByText('Couldn’t open this copy').waitFor();
  assert.equal(await opened(), '');
  console.log('Reopened from this Mac · altered PDF refused');
}

try {
  const network = process.argv.includes('--network');
  await desktop(
    profile,
    null,
    async (session) => {
      await browse(session);
      if (network) await download(session);
    },
    { catalogue: true, online: network },
  );
  await desktop(
    profile,
    null,
    async (session) => {
      const started = Date.now();
      // The two books from the folder are still there.
      await session.page.getByText((manifest.count + 2).toLocaleString('en-US') + ' books.').waitFor();
      console.log('Second start: every book after', Date.now() - started, 'ms');
      if (network) await reopened(session);
    },
    { catalogue: true },
  );
  console.log('PASS · built-in catalogue' + (network ? ' · real download' : ''));
} finally {
  rmSync(profile, { recursive: true, force: true });
}
