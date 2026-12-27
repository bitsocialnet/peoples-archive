// The packaged app with its built-in catalogue, through visible controls.
//
//   node desktop/tests/library.mjs             search, filters and layouts, offline
//   node desktop/tests/library.mjs --network   also gets one public-domain book of
//                                              about 300 KB from archive.org or readers
//
// It never shares anything.
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { app, desktop } from './client.mjs';

const manifest = JSON.parse(readFileSync(join(app, 'Contents/Resources/catalogue/manifest.json')));
const everything = manifest.count.toLocaleString('en-US') + ' books';
const profile = mkdtempSync(join(realpathSync(tmpdir()), 'pa-library-'));
const btih = '91e127c5341f6ca17909ac475f40533782edf335';
const folder = join(profile, 'library/items', btih);
const number = (text) => Number(text.replace(/\D/g, ''));

async function browse({ client, page, capture }) {
  const started = Date.now();
  const search = page.locator('#query');
  const count = page.locator('#count');
  const books = page.locator('#results .book');
  const settled = (text) =>
    page.waitForFunction((t) => document.querySelector('#count').innerText === t, text);
  await books.first().waitFor();
  console.log('First books after', Date.now() - started, 'ms');
  // Usable before the whole catalogue has loaded.
  await search.fill('dictionary');
  await page.waitForFunction(() => /^[\d,]+ books$/.test(document.querySelector('#count').innerText));
  await search.fill('');
  await page.getByText(everything + '.').waitFor({ timeout: 60000 });
  await settled(everything);
  console.log(everything, 'after', ((Date.now() - started) / 1000).toFixed(1), 's');
  await capture('library');

  await search.fill('mary shelley frankenst');
  await page.waitForFunction(() => /^[1-9]\d? books?$/.test(document.querySelector('#count').innerText));
  assert.match(await books.first().getAttribute('aria-label'), /Frankenstein.*Shelley/i);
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
  await page.waitForFunction(() => /1[4-6]\d\d/.test(document.querySelector('#results .book').innerText));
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
      await client.evaluate(
        ({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].setSize(w, 814),
        width,
      );
      await page.waitForFunction((w) => window.innerWidth === w, width);
      const wide = await page.evaluate(() =>
        ['detail', 'results', 'facets', 'toolbar'].filter((id) => {
          const node = document.getElementById(id);
          return node.scrollWidth > node.clientWidth + 1;
        }),
      );
      assert.deepEqual(wide, [], view + ' at ' + width);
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

  await page.locator('#nav [data-value=indexes]').click();
  await page.getByText('Included with the app', { exact: true }).first().waitFor();
  await page.getByText(/dated 1930 or earlier/).waitFor();
  await capture('library-source');
  await page.locator('#nav [data-value=browse]').click();
}

async function download({ client, page, capture }) {
  const button = (name) => page.getByRole('button', { name, exact: true });
  await page.locator('#query').fill('rays of the eastern star');
  await page.waitForFunction(() => document.querySelector('#count').innerText === '1 book');
  await page.locator('#results .book').first().click();
  await page.getByRole('radio', { name: 'Plain text' }).check();
  await button('Download').click();
  await button('Read text').waitFor({ timeout: 60000 });
  await button('Also get the scanned pages (PDF)').click();
  await button('Open PDF').waitFor({ timeout: 60000 });
  await capture('library-saved');
  const { files, book } = JSON.parse(readFileSync(join(folder, 'receipt.json')));
  assert.equal(book.btih, btih);
  // The digests recorded when this torrent was first checked by hand.
  assert.equal(files.pdf.sha256, '6f738cd6f7c50952181c5e9f4609aeb4b322d4df98734eb678e9ad353ded880b');
  assert.equal(files.text.sha256, 'db4ab3a01bffe3f8e1996c58308846c7f5626505ac6d6bb6f1505d768724e132');
  assert.deepEqual(readdirSync(join(profile, 'library')).sort(), ['books', 'items']);
  await button('File details').click();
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

async function reopened({ client, page, capture }) {
  const button = (name) => page.getByRole('button', { name, exact: true });
  const opened = () => client.evaluate(() => globalThis.openedPath);
  await client.evaluate(({ shell }) => {
    shell.openPath = async (path) => {
      globalThis.openedPath = path;
      return '';
    };
  });
  await page.locator('#nav [data-value=saved]').click();
  assert.equal(
    await page.locator('#facets label', { hasText: 'Internet Archive' }).locator('small').innerText(),
    '1',
  );
  await page.locator('#results .book').click();
  await button('Read text').click();
  await page.locator('#body-start').waitFor();
  assert.match(await page.locator('#body-start').innerText(), /Eastern Star/i);
  await capture('library-reading');
  await button('Library').click();
  await button('Open PDF').click();
  await page.waitForTimeout(500);
  const path = await opened();
  assert.ok(path.startsWith(folder) && path.endsWith('.pdf'), path);
  // One changed byte is enough to refuse the file.
  const bytes = readFileSync(path);
  bytes[1000] ^= 1;
  writeFileSync(path, bytes);
  await client.evaluate(() => (globalThis.openedPath = ''));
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
    { catalogue: true },
  );
  await desktop(
    profile,
    null,
    async (session) => {
      const started = Date.now();
      await session.page.getByText(everything + '.').waitFor();
      console.log('Second start: every book after', Date.now() - started, 'ms');
      if (network) await reopened(session);
    },
    { catalogue: true },
  );
  console.log('PASS · built-in catalogue' + (network ? ' · real download' : ''));
} finally {
  rmSync(profile, { recursive: true, force: true });
}
