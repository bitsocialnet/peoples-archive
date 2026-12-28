// Started by indexers.py, which owns the private network.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import type { Locator, Page } from 'playwright-core';
import { build } from 'vite';
import { desktop } from '../desktop/tests/client.ts';
import { catalogueOf, item } from './fixture.ts';
import { serve } from './site.ts';

const { community, node, folder } = JSON.parse(readFileSync(0, 'utf8')) as { community: string; node: string; folder: string };
const home = resolve(import.meta.dirname, '..');
const books = join(folder, 'Comics');
mkdirSync(books);
writeFileSync(join(books, 'Winsor McCay - Little Nemo (1905).cbz'), 'not really a comic');
writeFileSync(join(books, 'Winsor McCay - Little Nemo (1905).pdf'), 'nor a PDF');
const [list, key] = [join(folder, 'list'), join(folder, 'indexer.key')];

// The tool, as someone would use it: it asks, and gets an answer.
async function tool(args: string[], answers: string[] = []): Promise<string> {
  const child = spawn('node', ['indexers/cli.ts', ...args, '--key', key, '--node', node], { cwd: home, stdio: ['pipe', 'pipe', 'inherit'] });
  let said = '';
  let answered = 0;
  child.stdout.setEncoding('utf8').on('data', (text: string) => {
    said += text;
    while (answered < answers.length && (said.match(/(?:to go on|Answer): /g)?.length ?? 0) > answered) child.stdin.write(answers[answered++] + '\n');
  });
  const code = await new Promise((done) => child.once('close', done));
  assert.equal(code, 0, said);
  return said;
}
async function post(fits: RegExp): Promise<string> {
  const said = await tool(['post', list, '--to', community], ['yes', 'readers']);
  // The tool says what it found out about the community before it asks whether to post there.
  assert.match(said, fits);
  assert.match(said, /Its rules:\n\s+1\. Old books only\./);
  return /address is (\S+)/.exec(said)?.[1] ?? '';
}

assert.match(await tool(['make', list, '--name', 'Early comics', '--about', 'Newspaper strips', books]), /1 book listed/);
const first = await post(/Reading Room: Not clear if it’s for book lists\. .*no posts yet/);
assert.match(first, /^Qm/);
console.log('The tool made a list and posted it, answering the community’s question');

const collection = (page: Page, name: string) => page.locator('.collection', { hasText: name });
const press = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' }).click();
const more = async (page: Page, name: string, choice: string) => {
  await press(page, 'More about ' + name);
  await collection(page, name).locator('.menu').getByRole('button', { name: choice, exact: true }).click();
};
async function follow(page: Page, others: number, capture: (name: string) => Promise<unknown>, open: () => Promise<unknown>): Promise<void> {
  // The reader's own node, in the settings.
  await open();
  await page.evaluate(() => document.querySelector<HTMLElement>('#settings')?.click());
  await press(page, 'Change connections');
  await capture('connections');
  await page.locator('#modal input[name=node]').fill('http://example.org');
  await page.getByText('Check this address: http://example.org').waitFor();
  await page.locator('#modal input[name=node]').fill(node);
  await press(page, 'Save');
  await page.locator('#modal').waitFor({ state: 'hidden' });

  await press(page, 'Add a collection');
  await page.locator('#source-link').fill('not an address');
  await press(page, 'Look');
  await page.getByText('That isn’t a web link or a community address.').waitFor();
  await page.locator('#source-link').fill(community);
  await press(page, 'Look');
  await page.locator('.offers h3', { hasText: 'Shared in Reading Room' }).waitFor();
  await page.getByText('Check who shared these').click();
  await capture('found');
  await press(page, 'Add Early comics');
  await page.getByText('Early comics is added').waitFor();
  await page.keyboard.press('Escape');
  const added = collection(page, 'Early comics');
  const books = (n: number) => added.getByRole('button', { name: `See ${n} book${n === 1 ? '' : 's'} in Early comics` });
  await books(1).waitFor();
  assert.match(await added.innerText(), /Newspaper strips[\s\S]*1 book[\s\S]*From Reading Room/);
  await capture('collections');

  // Its book is in the search, next to the others.
  await books(1).click();
  await page.locator('#count', { hasText: /^1 book$/ }).waitFor();
  await page.locator('#results .book', { hasText: 'Little Nemo' }).first().waitFor();
  await open();
  assert.equal(await page.locator('.collection .manage').count(), others + 1);
  if (others) {
    await more(page, 'Early comics', 'Move up');
    await page.waitForFunction(() => document.querySelector('.collection h2')?.textContent === 'Early comics');
  }
  await page.getByRole('switch', { name: 'Search Early comics' }).click();
  await added.getByText('Turned off').waitFor();
  assert.equal(await added.getByRole('button', { name: /^See / }).count(), 0);
  await page.getByRole('switch', { name: 'Search Early comics' }).click();
  await books(1).waitFor();
}
// A community publishes what it accepted a little later, so look more than once.
async function check(page: Page, expected: Locator): Promise<void> {
  for (let i = 0; i < 6 && !(await expected.isVisible()); i++) {
    await press(page, 'Check for new versions');
    await expected.waitFor({ timeout: 5000 }).catch(() => {});
  }
  assert.ok(await expected.isVisible(), 'nothing changed');
}
const update = (page: Page) => check(page, collection(page, 'Early comics').getByRole('button', { name: /^See 2 books/ }));
async function withdrawn(page: Page): Promise<void> {
  await check(page, collection(page, 'Early comics').getByText('Taken down', { exact: true }));
  // Whoever still has it can bring it back, under a name of their own.
  await collection(page, 'Early comics').getByRole('button', { name: 'Bring back Early comics' }).waitFor();
  await more(page, 'Early comics', 'Remove');
  await press(page, 'Remove collection');
  await collection(page, 'Early comics').waitFor({ state: 'detached' });
}

process.env.VITE_TRACKERS = '';
process.env.VITE_STUN = '';
const site = join(home, 'local/web-test');
const screens = join(home, 'local/web-test-screens');
mkdirSync(screens, { recursive: true });
await build({ root: home, logLevel: 'error', build: { outDir: site, emptyOutDir: true } });
const { web, address } = await serve(site, catalogueOf([item('webtest00one', 'A built-in book', { before: 10, lines: 10, after: 10 }).book]));
const browser = await chromium.launch({ channel: 'chrome' });
const problems: string[] = [];
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, serviceWorkers: 'block' });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('request', (request) => {
    if (!/^(?:https?|wss?):\/\/127\.0\.0\.1:|^(?:blob|data):/.test(request.url())) problems.push('Asked ' + request.url());
  });
  await page.goto(address + '#collections');
  const link = (to: string) => page.evaluate((hash) => (location.hash = hash), to);
  const shot = (name: string) => page.screenshot({ path: join(screens, `shared-${name}.png`) });
  const run = follow(page, 1, shot, () => link('#collections'));
  await run.catch(async (error: unknown) => {
    await shot('failed');
    throw error;
  });
  // The choice survives a reload, and the list too.
  await page.reload();
  await collection(page, 'Early comics')
    .getByRole('button', { name: /^See 1 book / })
    .waitFor();
  // The built-in list is no exception.
  await more(page, 'Internet Archive', 'Remove');
  await press(page, 'Remove collection');
  await page.getByRole('switch', { name: 'Search Internet Archive' }).waitFor({ state: 'detached' });
  await press(page, 'Add Internet Archive');
  await page.getByRole('switch', { name: 'Search Internet Archive' }).waitFor();
  console.log('Web app: found it, added it, searched it, moved it, turned it off and on, and kept it after a reload');

  const profile = join(folder, 'mac');
  mkdirSync(profile);
  await desktop(profile, null, async ({ page: mac, capture }) => {
    await follow(
      mac,
      0,
      (name) => capture('collections-' + name),
      () => mac.locator('#nav [data-value=collections]').click(),
    );
    console.log('Mac app: the same');

    // A second version replaces the first, and taking the post back removes it.
    writeFileSync(join(books, 'George Herriman - Krazy Kat (1913).cbz'), 'nor this');
    assert.match(await tool(['make', list, '--name', 'Early comics', '--about', 'Newspaper strips', books]), /2 books listed/);
    const second = await post(/Reading Room: Made for book lists\. Its only post is a book list\./);
    await Promise.all([update(mac), update(page)]);
    console.log('Both apps took the new version');
    await tool(['take-back', second, '--to', community], ['yes', 'readers']);
    await tool(['take-back', first, '--to', community], ['yes', 'readers']);
    await Promise.all([withdrawn(mac), withdrawn(page)]);
    console.log('Both apps dropped the list after its publisher took it back');
  });
  assert.deepEqual(problems, []);
} finally {
  await browser.close();
  web.close();
}
