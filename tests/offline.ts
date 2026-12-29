// The web app after its website is gone. A server on this Mac plays a site that
// stops, comes back with someone else's page, loses its files, and gets a new
// version. Then a saved copy of the site runs at another address.
//
//   corepack yarn test:offline            Chrome
//   corepack yarn test:offline firefox    or webkit. BROWSER can name the program.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join, normalize, resolve } from 'node:path';
import * as playwright from 'playwright-core';
import type { Page } from 'playwright-core';
import { build } from 'vite';
import { catalogueOf, item } from './fixture.ts';
import { types } from './site.ts';

const home = resolve(import.meta.dirname, '..');
const engine = process.argv[2] ?? 'chrome';
const screens = join(home, 'local/web-test-screens');
mkdirSync(screens, { recursive: true });
const temp = mkdtempSync(join(tmpdir(), 'pa-offline-'));
const limit = setTimeout(() => {
  console.error('The test took too long');
  process.exit(1);
}, 100_000);

const books = [
  item('offline00one', 'A kept book', { before: 90_000, lines: 200, after: 90_000 }),
  item('offline00two', 'Another book', { before: 10, lines: 10, after: 10 }),
];
const list = catalogueOf(books.map(({ book }) => book));
async function site(name: string, server: string): Promise<string> {
  const folder = join(temp, name);
  process.env.VITE_TRACKERS = '';
  // Only so that the second version differs from the first.
  process.env.VITE_STUN = server;
  await build({ root: home, mode: 'bare', logLevel: 'error', build: { outDir: folder, emptyOutDir: true } });
  mkdirSync(join(folder, 'catalogue'));
  for (const [file, data] of list) writeFileSync(join(folder, 'catalogue', file), data);
  return folder;
}
const versionOf = (folder: string) => (JSON.parse(readFileSync(join(folder, 'files.json'), 'utf8')) as { version: string }).version;

type Answer = { status: number; type?: string; data?: Buffer | string };
const from =
  (folder: string, prefix = '/') =>
  (path: string): Answer => {
    const name = path === prefix ? 'index.html' : path.slice(prefix.length);
    const file = join(folder, name);
    if (!path.startsWith(prefix) || !existsSync(file)) return { status: 404 };
    return { status: 200, type: types[extname(file)], data: readFileSync(file) };
  };
const parked = (): Answer => ({ status: 200, type: 'text/html', data: '<title>For sale</title><h1>This domain is for sale</h1>' });
let answer: (path: string) => Answer;
let asked: string[] = [];
async function listen(port = 0): Promise<{ server: Server; port: number }> {
  const server = createServer(({ url = '/' }, response) => {
    const path = decodeURIComponent(normalize(new URL(url, 'http://localhost').pathname));
    asked.push(path);
    const { status, type, data } = answer(path);
    response.writeHead(status, { 'content-type': type ?? 'application/octet-stream', connection: 'close' }).end(data);
  });
  await new Promise<void>((done) => server.listen(port, '127.0.0.1', done));
  return { server, port: (server.address() as AddressInfo).port };
}
const stop = (server: Server) =>
  new Promise<void>((done) => {
    server.close(() => done());
    server.closeAllConnections();
  });

const [first, second] = [await site('first', 'stun:127.0.0.1:1'), await site('second', 'stun:127.0.0.1:2')];
assert.notEqual(versionOf(first), versionOf(second));
answer = from(first);
let { server, port } = await listen();
const address = `http://127.0.0.1:${port}/`;
const browser =
  engine === 'chrome'
    ? await playwright.chromium.launch({ channel: 'chrome' })
    : await playwright[engine as 'firefox' | 'webkit'].launch({ executablePath: process.env.BROWSER });
const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, acceptDownloads: true });
// Stands in for archive.org, which is a different website and still there.
await context.route('https://archive.org/**', async (route) => {
  const [, , id, name] = new URL(route.request().url()).pathname.split('/');
  const data = books.find(({ book }) => book.id === id)?.files.get(name);
  return data ? route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, body: data }) : route.abort();
});
const problems: string[] = [];
const open = async (url = address): Promise<Page> => {
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  page.on('pageerror', (error) => problems.push(error.message));
  await page.goto(url);
  return page;
};
const versions = (page: Page) => page.evaluate(async () => (await caches.keys()).filter((key) => key.startsWith('app-')).map((key) => key.slice(4)));
// Everything that has to work without the site.
async function works(when: string) {
  const page = await open(address + '#browse');
  await page.locator('#results .book').nth(1).waitFor();
  await page.locator('#query').fill('kept');
  await page.locator('#count', { hasText: /^1 book$/ }).waitFor();
  await page.locator('#results .book').click();
  // Downloaded the first time, while the site is already gone. After that it is saved.
  const get = page.getByRole('button', { name: 'Download plain text' });
  const read = page.getByRole('button', { name: 'Read', exact: true });
  await read.waitFor();
  if (await get.isVisible()) await get.click();
  await read.click();
  await page.locator('#pages', { hasText: 'Line 200 of A kept book' }).waitFor();
  assert.equal(await page.title(), 'People’s Archive');
  // The browser looks for a new version now and then. What it finds here is none.
  await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.update().catch(() => {}));
  await page.reload();
  await page.locator('#results .book').first().waitFor();
  await page.locator('#nav [data-value=collections]').click();
  await page.locator('.collection .statusline', { hasText: '2 books' }).waitFor();
  assert.deepEqual(await versions(page), [versionOf(first)]);
  await page.close();
  console.log('Opens, searches and reads ·', when);
}

try {
  let page = await open();
  await page.locator('.banner').waitFor();
  await page.screenshot({ path: join(screens, 'keep-home.png'), fullPage: true });
  await page.locator('.banner').getByRole('button', { name: 'See how' }).click();
  await page.getByText('This browser has a copy, with 2 files to search.').waitFor();
  await page.screenshot({ path: join(screens, 'keep-page.png') });
  await page.goto(address);
  await page.getByRole('button', { name: 'Close for good' }).click();
  await page.reload();
  await page.locator('.helps').waitFor();
  assert.equal(await page.locator('.banner').count(), 0);
  await page.close();
  console.log('Kept after the first visit · banner closed for good');

  await stop(server);
  await works('server stopped');
  answer = parked;
  ({ server, port } = await listen(port));
  asked = [];
  await works('somebody else’s page at the address');
  assert.ok(asked.includes('/service.js') && asked.includes('/catalogue/manifest.json'), 'it did ask');
  answer = () => ({ status: 404 });
  await works('every file missing');

  // The site is back with a new version. A page that is open keeps working, and the next one is new.
  answer = from(first);
  page = await open(address + '#keep');
  answer = from(second);
  await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.update());
  await page.waitForFunction(async (name) => (await caches.keys()).includes(name), 'app-' + versionOf(second));
  await page.waitForFunction(async () => {
    const { installing, waiting, active } = (await navigator.serviceWorker.getRegistration()) ?? {};
    // Until it has taken over this page too, the files still come from the one before.
    return !installing && !waiting && active?.state === 'activated' && navigator.serviceWorker.controller === active;
  });
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download the site' }).click();
  const zip = join(temp, 'site.zip');
  await (await download).saveAs(zip);
  await page.getByText('Unzip it and follow how-to-host.txt inside.').waitFor();
  assert.deepEqual(await versions(page), [versionOf(first), versionOf(second)]);
  await page.close();
  await stop(server);
  page = await open(address + '#browse');
  await page.locator('#results .book').nth(1).waitFor();
  console.log('Took the new version · the one before stays for pages that are open');

  // The zip alone makes a working site, also in a folder of another one.
  execFileSync('/usr/bin/unzip', ['-q', zip, '-d', join(temp, 'copy')]);
  const copy = join(temp, 'copy/peoples-archive');
  const { version, files } = JSON.parse(readFileSync(join(copy, 'files.json'), 'utf8')) as { version: string; files: string[] };
  assert.equal(version, versionOf(second));
  const source = join(temp, 'second');
  for (const file of [...files, ...[...list.keys()].map((name) => 'catalogue/' + name)])
    assert.ok(readFileSync(join(copy, file)).equals(readFileSync(join(source, file))), file);
  assert.deepEqual(readdirSync(copy).sort(), readdirSync(source).sort());
  answer = from(copy, '/books/library/');
  const mirror = await listen();
  const other = `http://127.0.0.1:${mirror.port}/books/library/`;
  page = await open(other + '#keep');
  await page.getByText('This browser has a copy, with 2 files to search.').waitFor();
  await page.close();
  await stop(mirror.server);
  page = await open(other + '#browse');
  await page.locator('#results .book').nth(1).waitFor();
  console.log('The downloaded site runs in a folder at another address, and survives it too');
  assert.deepEqual(problems, []);
  console.log('PASS · without the website ·', engine);
} catch (error) {
  await Promise.all(context.pages().map((page, i) => page.screenshot({ path: join(screens, `offline-failed-${i}.png`) }).catch(() => {})));
  console.error(problems);
  throw error;
} finally {
  clearTimeout(limit);
  await browser.close();
  rmSync(temp, { recursive: true, force: true });
}
process.exit();
