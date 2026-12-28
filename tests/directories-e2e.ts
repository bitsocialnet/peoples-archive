// End-to-end browser verification of BSIP-19 Directories, CPASS Curator Pass config,
// pluggable directory sources, snapshot import, Mirror zip export, and in-app Publish.
//
//   corepack yarn test:directories
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join, normalize, resolve } from 'node:path';
import * as playwright from 'playwright-core';
import { build } from 'vite';
import { writeShardedCollection } from '../catalogue/shards.ts';
import { catalogueOf, item } from './fixture.ts';
import { types } from './site.ts';

const home = resolve(import.meta.dirname, '..');
const screens = join(home, 'local/web-test-screens');
mkdirSync(screens, { recursive: true });
const temp = mkdtempSync(join(tmpdir(), 'pa-dir-e2e-'));
const limit = setTimeout(() => {
  console.error('The directories E2E test took too long');
  process.exit(1);
}, 100_000);

const books = [item('dirtest00one', 'Frankenstein', { before: 20, lines: 20, after: 20 })];
const list = catalogueOf(books.map(({ book }) => book));

process.env.VITE_TRACKERS = '';
const out = join(temp, 'site');
await build({ root: home, mode: 'bare', logLevel: 'error', build: { outDir: out, emptyOutDir: true } });
mkdirSync(join(out, 'catalogue'));
for (const [file, data] of list) writeFileSync(join(out, 'catalogue', file), data);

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

try {
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: /Directories/ }).click();
  await page.getByRole('heading', { name: 'Directories', level: 1 }).waitFor();

  // Verify all 5 shipped BSIP-19 slots render.
  for (const title of ['/books/', '/textbooks/', '/papers/', '/comics/', '/reference/']) {
    await page.getByRole('heading', { name: new RegExp(title) }).waitFor();
  }

  // Import a BSIP-19 Format 1 snapshot into the default source for /books/.
  const keyA = '12D3KooW' + 'A'.repeat(44);
  const keyB = '12D3KooW' + 'B'.repeat(44);
  const snapV2 = JSON.stringify({
    schemaVersion: 1,
    revision: 2,
    directoryCode: 'books',
    communities: [
      { address: 'classics-hub.bso', publicKey: keyA, score: 12, addedAt: 1000 },
      { address: 'open-shelf.bso', publicKey: keyB, score: 5, addedAt: 1100 },
    ],
  });
  await page.getByRole('button', { name: 'Import snapshot' }).first().click();
  await page.locator('#modal textarea').fill(snapV2);
  await page.locator('#modal button.primary').click();
  await page.getByText('classics-hub.bso').waitFor();
  await page.getByText('#1 Winner').waitFor();

  // Configure Curator Pass (CPASS) test contract and verify BSIP-18 gossipsub topic appears!
  await page.getByRole('button', { name: /Curator Pass/ }).click();
  await page.locator('#modal input').first().fill('0x13d41d6B8EA5C86096bb7a94C3557FCF184491b9');
  await page.getByRole('button', { name: 'Save pass settings' }).click();
  await page.getByText('Saved Curator Pass settings.').waitFor();
  await page.locator('#modal button[aria-label="Close"]').click();
  await page.locator('.dir-slot details summary').first().click();
  await page
    .getByText(/bitsocial-votes\/bafyrei/)
    .first()
    .waitFor();

  // Take a screenshot of the populated Directories page.
  await page.screenshot({ path: join(screens, 'directories-page.png') });

  // Add and remove a custom pluggable BSIP-19 directory source.
  await page.getByRole('button', { name: 'Add directory source' }).click();
  await page.getByLabel('Source name').fill('Science Archive Coop');
  await page.getByLabel('Namespace').fill('sci-coop');
  await page.getByLabel('HTTPS folder URL').fill('https://coop.example/dirs/');
  await page.locator('#modal button.primary').click();
  await page.getByText('Science Archive Coop').waitFor();
  await page.locator('.dir-sources li').filter({ hasText: 'Science Archive Coop' }).getByRole('button', { name: 'Remove' }).click();
  assert.equal(await page.getByText('Science Archive Coop').count(), 0);

  // Navigate to Indexers, test Mirror zip export of built-in catalogue.
  await page.getByRole('button', { name: /Indexers/ }).click();
  await page.getByRole('heading', { name: 'Indexers', level: 1 }).waitFor();
  await page.screenshot({ path: join(screens, 'indexers-page.png') });
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page
      .getByRole('button', { name: /^Mirror / })
      .first()
      .click(),
  ]);
  const zipPath = join(temp, 'mirror.zip');
  await download.saveAs(zipPath);
  const unpack = join(temp, 'mirror-out');
  mkdirSync(unpack);
  execFileSync('/usr/bin/unzip', ['-q', zipPath, '-d', unpack]);
  const mirrored = readdirSync(unpack);
  assert.ok(mirrored.includes('manifest.json'), 'mirror zip should include manifest.json');
  assert.ok(mirrored.includes('how-to-mirror.txt'), 'mirror zip should include how-to-mirror.txt');
  assert.ok(
    mirrored.some((f) => f.endsWith('.part')),
    'mirror zip should include .part file',
  );

  // Open Publish a list modal, make a quick browser key, and import an OPDS 2.0 JSON feed!
  await page.getByRole('button', { name: 'Publish a list' }).click();
  await page.getByRole('button', { name: 'Make a key' }).click();
  await page.getByLabel('Name').fill('Test Curator');
  const [keyDownload] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Make my key and save it' }).click()]);
  await keyDownload.path();
  await page.getByRole('button', { name: 'I’ve saved it' }).click();

  await page.getByRole('button', { name: 'Publish a list' }).click();
  const opdsPath = join(temp, 'sample-opds.json');
  writeFileSync(
    opdsPath,
    JSON.stringify({
      publications: [
        {
          metadata: { identifier: 'urn:openstax:calc1', title: 'Calculus Volume 1', author: [{ name: 'Gilbert Strang' }], language: 'en', published: '2024-01-01' },
          links: [{ rel: 'http://opds-spec.org/acquisition/open-access', href: 'https://openstax.org/calc1.pdf', type: 'application/pdf' }],
        },
      ],
    }),
  );
  await page.locator('#modal input[type="file"]').setInputFiles(opdsPath);
  await page.getByText('Calculus Volume 1').waitFor();
  await page.screenshot({ path: join(screens, 'publish-modal.png') });
  await page.locator('#modal button[aria-label="Close"]').click();

  // Exercise the in-app sharded collection.json picker against a local mocked HTTPS open-access shard set.
  const shardDir = join(temp, 'oa-shards');
  writeShardedCollection(
    shardDir,
    [
      {
        id: 'arxiv:2501.00001',
        title: 'Distributed Open Libraries',
        author: 'Ada Lovelace',
        volume: '',
        year: 2025,
        language: 'eng',
        btih: '',
        formats: ['pdf'],
        files: [{ format: 'pdf', path: 'arxiv/Distributed Open Libraries.pdf', bytes: 0, url: 'https://arxiv.org/pdf/2501.00001.pdf' }],
        doi: '10.48550/arXiv.2501.00001',
      },
      {
        id: 'arxiv:2501.00002',
        title: 'Bibliothèques Ouvertes',
        author: 'Émilie du Châtelet',
        volume: '',
        year: 2025,
        language: 'fre',
        btih: '',
        formats: ['pdf'],
        files: [{ format: 'pdf', path: 'arxiv/Bibliothèques Ouvertes.pdf', bytes: 0, url: 'https://arxiv.org/pdf/2501.00002.pdf' }],
      },
    ],
    { name: 'Open Papers', about: 'Language-sharded OA preprints', created: '2026-12-27', rights: null, strategy: 'language' },
  );
  await context.route('https://oa-shards.example/**', async (route) => {
    const rel = new URL(route.request().url()).pathname.replace(/^\/+/, '');
    const full = join(shardDir, rel);
    return existsSync(full) ? route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, body: readFileSync(full) }) : route.fulfill({ status: 404 });
  });

  await page.getByRole('button', { name: 'Browse collection' }).click();
  await page.getByLabel('Collection or mirror URL').fill('https://oa-shards.example/collection.json');
  await page.getByRole('button', { name: 'Inspect shards' }).click();
  await page.getByText('Open Papers · ENG').waitFor();
  await page.getByText('Open Papers · FRE').waitFor();
  await page.screenshot({ path: join(screens, 'collection-modal.png') });
  await page.getByRole('button', { name: /Add 2 selected shards/ }).click();
  await page.getByText('Open Papers · ENG').waitFor();

  // Verify the newly added OA shard book is immediately searchable by DOI in Browse!
  await page
    .getByRole('button', { name: /Browse/ })
    .first()
    .click();
  await page.locator('#query').fill('10.48550/arXiv.2501.00001');
  await page.getByText('Distributed Open Libraries').first().waitFor();

  assert.deepEqual(consoleErrors, [], 'No uncaught page errors');
  console.log('Directories, CPASS, Mirror zip, Publish, and Sharded Collection E2E passed cleanly.');
} finally {
  clearTimeout(limit);
  await browser.close();
  await new Promise<void>((done) => {
    server.close(() => done());
    server.closeAllConnections();
  });
  rmSync(temp, { recursive: true, force: true });
}
