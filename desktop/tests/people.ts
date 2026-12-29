// Profiles in the packaged Mac app and in the web app, with other computers on
// a private network on this Mac.
//
//     corepack yarn electron:build && node desktop/tests/people.ts
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import type { Page } from 'playwright-core';
import { build } from 'vite';
import type { PeopleInfo } from '../../src/bridge.ts';
import { catalogueOf, item } from '../../tests/fixture.ts';
import { allOff, Computer, network, newKey, serverOn, step, temp, texts } from '../../tests/computer.ts';
import { serve } from '../../tests/site.ts';
import { desktop, output, resize } from './client.ts';
import type { Session } from './client.ts';

const home = resolve(import.meta.dirname, '../..');
const profile = join(temp, 'mac');
mkdirSync(profile);
const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();
const mac = (run: (session: Session) => Promise<void>) => desktop(profile, null, run, { only: network });
const saved = () => JSON.parse(readFileSync(join(profile, 'people/people.json'), 'utf8')) as PeopleInfo;
const me = () => JSON.parse(readFileSync(join(profile, 'library/me.json'), 'utf8')) as { key: string };
// Opening at login is a setting of the whole Mac, so the test only watches what the app asks for.
const watchLogin = ({ client }: Session) =>
  client.evaluate(({ app }) => {
    const asked: unknown[] = [];
    Object.assign(globalThis, { asked });
    app.setLoginItemSettings = (settings) => void asked.push(settings.openAtLogin);
  });
const askedLogin = ({ client }: Session) => client.evaluate(() => (globalThis as unknown as { asked: unknown[] }).asked);

try {
  const { privateKey, author: friend } = await newKey();
  const other = await new Computer('friend').on();
  await other.host.create({ name: 'Grace', about: 'Reads on trains', picture: '' }, privateKey);
  await other.host.post('Little Nemo is complete now.');
  let mine = '';
  const file = join(profile, 'my key.txt');

  await mac(async (session) => {
    const { page, client, capture } = session;
    await watchLogin(session);
    assert.ok(!existsSync(join(profile, 'people')), 'nothing starts by itself');
    await page.locator('#me').click();
    await page.getByRole('heading', { name: 'Your profile', level: 1 }).waitFor();
    await capture('people-before');
    await client.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = () => Promise.resolve({ canceled: false, filePath });
    }, file);
    await press(page, 'Continue without email');
    await page.locator('#modal input[name=name]').fill('Ada');
    await press(page, 'Make my name and save the key');
    await press(page, 'I’ve saved it');
    await page.locator('.profile-head h1', { hasText: 'Ada' }).waitFor();
    mine = me().key;
    assert.match(readFileSync(file, 'utf8'), new RegExp(`Address: ${mine}\nKey: [A-Za-z0-9+/]{43}=`));
    assert.ok(!existsSync(join(profile, 'people')), 'a name alone starts nothing');
    await press(page, 'Make one');
    assert.match(await page.locator('.profile-places').innerText(), /Sign up first[\s\S]*IP address/);
    await page.locator('.profile-places').getByRole('button', { name: 'On this Mac' }).click();
    await page.getByText('It runs on this Mac').waitFor({ timeout: 60_000 });
    await press(page, 'Edit profile');
    await page.locator('.profile-form textarea[name=about]').fill('Keeps old novels.\nMostly the 1830s.');
    await press(page, 'Save');
    await page.locator('.profile-head .about', { hasText: 'Mostly the 1830s.' }).waitFor();
    step('Made a profile in the Mac app');
    await page.locator('#notes textarea').fill('I keep the 1831 Frankenstein.');
    await press(page, 'Post publicly');
    await page.locator('#notes textarea').fill('Looking for the 1818 printing with the original preface.');
    await page.locator('#notes .notes', { hasText: '1831 Frankenstein' }).waitFor();
    await page.waitForFunction(() => !document.querySelector<HTMLButtonElement>('#notes form button')?.disabled);
    assert.equal(await page.locator('#notes textarea').inputValue(), 'Looking for the 1818 printing with the original preface.');
    assert.equal(saved().own?.key, mine);

    const address = page.locator('#find-person input');
    await address.fill('hello');
    await page.locator('#find-person button').click();
    await page.getByText('That isn’t an address.').waitFor();
    await press(page, 'Your profile');
    await address.fill(friend);
    await page.locator('#find-person button').click();
    await page.locator('#person h1', { hasText: 'Grace' }).waitFor({ timeout: 60_000 });
    await press(page, 'Follow');
    await page.getByRole('button', { name: 'Unfollow' }).waitFor();
    await press(page, 'Your profile');
    await page.locator('#following h3', { hasText: 'Grace' }).waitFor();
    for (let i = 0; i < 300 && !Object.keys((saved().following as unknown as { kept: { records: object } }[])[0].kept.records).length; i++) await pause(100);
    step('Posted, saved the key, looked somebody up and followed them');

    const inUse = page.locator('#node .usage');
    await inUse.getByText('Memory').waitFor();
    const login = page.getByRole('switch', { name: 'Open at login' });
    assert.ok(await login.isDisabled());
    await page.locator('#node').getByRole('switch', { name: 'Keep running when the window is closed' }).click();
    await login.click();
    await page.waitForFunction(() => document.querySelectorAll('#node [role=switch]:checked').length === 2);
    assert.deepEqual(await askedLogin(session), [false, true]);
    await page.locator('#results').evaluate((node) => node.scrollTo(0, 0));
    await capture('people');
    await resize(session, 970, 650);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    await capture('people-small');

    // Without a window, the profile stays. Opening the app again brings the window back.
    await page.close();
    await pause(1500);
    const reader = await new Computer('reader').on();
    assert.deepEqual(texts(await reader.host.look(mine)), ['I keep the 1831 Frankenstein.']);
    await reader.off();
    const [again] = await Promise.all([client.waitForEvent('window'), client.evaluate(({ app }) => void app.emit('activate'))]);
    await again.locator('#me', { hasText: 'Ada' }).click();
    await again.locator('.profile-head h1', { hasText: 'Ada' }).waitFor();
    step('Closed the window: the profile still answered, and the app opened again');
    await again.locator('#node').getByRole('switch', { name: 'Keep running when the window is closed' }).click();
    await again.waitForFunction(() => document.querySelectorAll('#node [role=switch]:checked').length === 0);
    assert.deepEqual((await askedLogin(session)).at(-1), false);
  });
  step('Quit');

  // The friend is away. This Mac has their profile, and passes it on.
  await other.off();
  await mac(async ({ page, capture }) => {
    await page.locator('#me', { hasText: 'Ada' }).click();
    await page.locator('#following h3', { hasText: 'Grace' }).waitFor();
    await page.locator('#node', { hasText: 'Running.' }).waitFor({ timeout: 60_000 });
    await pause(3000);
    const stranger = await new Computer('stranger').on();
    assert.deepEqual(texts(await stranger.host.look(friend)), ['Little Nemo is complete now.']);
    assert.equal((await stranger.host.look(mine)).name, 'Ada');
    step('Opened again: it passes on a friend’s profile while the friend is away');

    // The web app, in Chrome, through a node on the same network.
    const { rpc, off } = await serverOn(stranger);
    const site = join(home, 'local/web-test');
    await build({ root: home, logLevel: 'error', build: { outDir: site, emptyOutDir: true } });
    const { web, address } = await serve(site, catalogueOf([item('webtest00one', 'A built-in book', { before: 10, lines: 10, after: 10 }).book]));
    const browser = await chromium.launch({ channel: 'chrome' });
    try {
      const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, serviceWorkers: 'block' });
      const tab = await context.newPage();
      const asked: string[] = [];
      tab.on('request', (request) => asked.push(request.url()));
      // A link from before there was a page for profiles.
      await tab.goto(`${address}#people/${mine}`);
      await tab.getByText('see your IP address and whose profile you asked for').waitFor();
      await tab.evaluate(() => document.querySelector<HTMLElement>('#settings')?.click());
      await press(tab, 'Change connections');
      await tab.locator('#modal input[name=node]').fill(rpc);
      await press(tab, 'Save');
      await press(tab, 'Open this profile');
      await tab.locator('#person h1', { hasText: 'Ada' }).waitFor({ timeout: 60_000 });
      assert.match(await tab.locator('#person').innerText(), /Mostly the 1830s\.[\s\S]*Online within the last hour[\s\S]*1831 Frankenstein/);
      const screens = join(output, 'screens');
      await tab.screenshot({ path: join(screens, 'people-web.png') });
      await tab.setViewportSize({ width: 390, height: 844 });
      await pause(500);
      assert.equal(await tab.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
      await tab.screenshot({ path: join(screens, 'people-phone.png') });
      assert.deepEqual(
        asked.filter((url) => !/^(?:https?|ws):\/\/127\.0\.0\.1:|^(?:blob|data):/.test(url)),
        [],
      );
    } finally {
      await browser.close();
      web.close();
      await off();
    }
    step('Opened the same profile in the web app');

    await press(page, 'Unfollow');
    await page.locator('#following').waitFor({ state: 'detached' });
    await page.locator('#notes').getByRole('button', { name: 'Delete', exact: true }).click();
    await page.locator('#notes .notes').waitFor({ state: 'detached' });

    // With the guide, to a node of one's own. A wrong address leaves the profile where it is.
    const always = await serverOn(stranger);
    await press(page, 'Move it');
    await press(page, 'On your own Bitsocial node');
    const node = page.locator('#modal input[name=own-node]');
    await node.fill(always.rpc.replace(/\/[^/]*$/, '/wrong'));
    await press(page, 'Move my profile there');
    await page.locator('#modal .error', { hasText: 'the key at the end of the address is wrong' }).waitFor();
    assert.equal(saved().own?.key, mine);
    await capture('people-own-node');
    await node.fill(always.rpc);
    await press(page, 'Move my profile there');
    await page.locator('#modal').waitFor({ state: 'hidden', timeout: 90_000 });
    await page.getByText('Your own Bitsocial node keeps it online.').waitFor();
    assert.match((await stranger.host.look(mine)).about, /Mostly the 1830s/);
    step('Moved it from the Mac to a node of its own');
    await press(page, 'Delete it');
    await page.locator('#modal').getByRole('button', { name: 'Delete profile' }).click();
    await page.getByText('You have no public profile yet.').waitFor({ timeout: 60_000 });
    assert.equal(me().key, mine, 'the name and its key stay');
    await page.locator('#node', { hasText: 'Off.' }).waitFor();
    step('Deleted, and the node is off');
    await always.off();
    await stranger.off();
  });
} finally {
  await allOff();
}
