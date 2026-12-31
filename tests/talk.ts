// Writing about a book from a browser, on a private network on this Mac.
//
//     corepack yarn electron:build && corepack yarn test:talk
//     corepack yarn test:talk firefox    or webkit, without the Mac app. BROWSER can name the program.
//
// A community that asks a question first, somebody else who reads it, the web app
// in Chrome without a node of its own, and the packaged Mac app with the same key.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { join, resolve } from 'node:path';
import * as playwright from 'playwright-core';
import type { Browser, BrowserContext, Page } from 'playwright-core';
import { build } from 'vite';
import { desktop } from '../desktop/tests/client.ts';
import { Network } from '../indexers/network.ts';
import type { Step } from '../indexers/network.ts';
import type { Message } from '../src/bridge.ts';
import { linkOf } from '../talk/about.ts';
import { newPrivateKey } from '../talk/key.ts';
import { AccountService } from './accounts.ts';
import { allOff, Computer, communityOn, open, serverOn, step, temp } from './computer.ts';
import { catalogueOf, item } from './fixture.ts';
import { serve } from './site.ts';

const engine = (process.argv[2] ?? 'chrome') as 'chrome' | 'firefox' | 'webkit';
const home = resolve(import.meta.dirname, '..');
const site = join(home, 'local/talk-test', engine);
const screens = join(home, 'local/web-test-screens');
mkdirSync(screens, { recursive: true });
process.env.VITE_TRACKERS = '';
process.env.VITE_STUN = '';
const books = [item('webtest00one', 'A built-in book', { before: 10, lines: 10, after: 10 }), item('webtest00two', 'Another book', { before: 10, lines: 10, after: 10 })];
const press = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' }).click();
const posts = (page: Page) => page.locator('#detail .talk li');
const problems: string[] = [];

// The app only takes encrypted routers, so Chrome gets this one under a name of its own. Browsers
// refuse to connect to an address on a private network, but not to `localhost`.
const ROUTER = 'https://router.test';
async function visitor(context: BrowserContext, address: string): Promise<Page> {
  await context.route(ROUTER + '/**', async (route) => {
    const answer = await fetch(route.request().url().replace(ROUTER, open.routers[0]));
    const body = (await answer.text()).replaceAll('/ip4/127.0.0.1/', '/dns4/localhost/');
    await route.fulfill({ status: answer.status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body });
  });
  // Covers and file sizes, which these made-up books don’t have.
  await context.route('https://archive.org/cors/**', (route) => route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(30_000);
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('request', (request) => {
    if (!/^(?:https?|wss?):\/\/(?:127\.0\.0\.1|localhost):|^https:\/\/(?:router\.test|pictures\.test|archive\.org\/cors)\/|^(?:blob|data):/.test(request.url()))
      problems.push('Asked ' + request.url());
  });
  await page.goto(address + '#profile');
  // A phone has it at the top.
  await page.locator('#settings, #settings-top').filter({ visible: true }).click();
  await press(page, 'Change connections');
  await page.locator('#modal textarea[name=routers]').fill(ROUTER);
  await press(page, 'Save');
  await page.locator('#modal').waitFor({ state: 'hidden' });
  return page;
}
async function openBook(page: Page, title: string): Promise<void> {
  // A phone has one page for every kind of file.
  await page.locator('#nav [data-value=book], #nav [data-value=browse]').filter({ visible: true }).click();
  await page.locator('#results .book', { hasText: title }).first().click();
  await page.locator('#detail h2', { hasText: title }).waitFor();
}
async function join_(page: Page, key: string, messages: RegExp): Promise<void> {
  await press(page, 'Add a community');
  await page.locator('#community-address').fill(key);
  await press(page, 'Look');
  await page.locator('#modal .found', { hasText: messages }).waitFor({ timeout: 60_000 });
  await press(page, 'Read and write here');
  await page.locator('#modal .found', { hasText: 'Its discussions show up in the Forum' }).waitFor();
  await page.keyboard.press('Escape');
}

let web: Awaited<ReturnType<typeof serve>>['web'] | undefined;
let browser: Browser | undefined;
const outside = new Network({ node: '', routers: open.routers });
try {
  const [host] = await Promise.all([new Computer('community', '', open).on(), build({ root: home, logLevel: 'error', build: { outDir: site, emptyOutDir: true } })]);
  const community = await communityOn(host);
  step('A community is up');

  // Somebody else, with a different app.
  const other = { name: 'Grace', privateKey: newPrivateKey() };
  const says = async (post: Parameters<Network['say']>[1]): Promise<Extract<Step, { cid: string }>> => {
    let said = await outside.say(community, post, other);
    if ('asked' in said) said = await outside.answer(['readers']);
    assert.ok('cid' in said, JSON.stringify(said));
    return said;
  };
  const hears = async (test: (messages: Message[]) => boolean): Promise<Message[]> => {
    for (let i = 0; i < 40; i++) {
      const { messages } = await outside.community(community);
      if (test(messages)) return messages;
      await new Promise((done) => setTimeout(done, 500));
    }
    assert.fail('nobody else saw it');
  };
  await says({ title: 'The first one', text: 'Does the scan have every page?', link: linkOf('webtest00one') });
  await says({ title: 'Something else', text: 'Not about a book.' });
  await hears((messages) => messages.length === 1);
  step('Somebody wrote about a book there');

  let address = '';
  const catalogue = catalogueOf(books.map(({ book }) => book));
  ({ web, address } = await serve(site, catalogue));
  browser = engine === 'chrome' ? await playwright.chromium.launch({ channel: 'chrome' }) : await playwright[engine].launch({ executablePath: process.env.BROWSER });
  const program = browser;
  const context = await program.newContext({ viewport: { width: 1280, height: 860 }, serviceWorkers: 'block' });
  const page = await visitor(context, address);
  const shot = (name: string, of = page) => of.screenshot({ path: join(screens, `talk-${engine === 'chrome' ? '' : engine + '-'}${name}.png`) });
  const run = async () => {
    await openBook(page, 'A built-in book');
    await page.getByText('Add one to see what they say, and to write here.').waitFor();
    await shot('none');
    await join_(page, community, /1 message about files/);
    await posts(page).filter({ hasText: 'Does the scan have every page?' }).waitFor();
    assert.match(await posts(page).innerText(), /Grace[\s\S]*The first one/);
    step(engine + ' read it, without a node');

    // The first message needs a name, and the file with its key.
    const box = page.locator('.talk > .compose textarea');
    await box.fill('It does.\nI checked the plates too.');
    await shot('compose');
    await press(page, 'Post publicly');
    await page.locator('#modal h2', { hasText: 'Sign up' }).waitFor();
    await page.getByText('What you wrote stays as it is, and is posted when you finish.').waitFor();
    await shot('sign-up');
    await press(page, 'Continue without email');
    await page.getByText('What others can see').click();
    assert.match(await page.locator('#modal').innerText(), /IP address[\s\S]*VPN/);
    await page.locator('#modal input[name=name]').fill('Ada');
    await shot('name');
    const [download] = await Promise.all([page.waitForEvent('download'), press(page, 'Make my name and save the key')]);
    const file = join(temp, download.suggestedFilename());
    await download.saveAs(file);
    assert.equal(download.suggestedFilename(), 'Ada key.txt');
    const [, key = ''] = /^Address: (12D3KooW\w+)\nKey: [A-Za-z0-9+/]{43}=$/m.exec(readFileSync(file, 'utf8')) ?? [];
    await page.getByText('Nobody can give you a new key.').waitFor();
    await shot('key');
    await press(page, 'I’ve saved it, post my message');

    // A wrong answer loses nothing.
    await page.getByText('Who keeps the books?').waitFor();
    await shot('question');
    await page.locator('#modal input').fill('nobody');
    await press(page, 'Continue');
    await page.locator('.compose .error', { hasText: 'The community didn’t take it' }).waitFor();
    await shot('refused');
    assert.equal(await box.inputValue(), 'It does.\nI checked the plates too.');
    await press(page, 'Post publicly');
    await page.locator('#modal input').fill('readers');
    await press(page, 'Continue');
    const own = posts(page).filter({ hasText: 'I checked the plates too.' });
    await own.getByText('Sent. Others see it once the community publishes it.').waitFor();
    assert.equal(await box.inputValue(), '');
    await shot('sent');
    const seen = (await hears((messages) => messages.length === 2)).find((m) => m.alias === 'Ada');
    assert.deepEqual([seen?.author, seen?.about, seen?.text], [key, ['webtest00one'], 'It does.\nI checked the plates too.']);
    step('Wrote a message with a new key, and somebody else has it');

    // The answer comes back.
    await says({ text: 'Thank you.', parent: seen?.cid, thread: seen?.cid });
    await hears((messages) => messages.length === 3);
    await page.evaluate(() => (location.hash = '#forum/latest'));
    await press(page, 'Refresh');
    await page.getByRole('button', { name: 'Refresh', disabled: false }).waitFor();
    await shot('people');
    // A message leads to its book, also where the list has no room for it.
    const lookLike = async (layout: string) => {
      await page.locator('#settings').click();
      await page.locator(`input[name=layout][value=${layout}]`).check({ force: true });
      await page.keyboard.press('Escape');
    };
    await lookLike('list');
    await page.locator('.forum-thread-list').getByRole('button', { name: 'Open A built-in book in Archive' }).first().click();
    await page.locator('#detail h2', { hasText: 'A built-in book' }).waitFor();
    await page.goBack();
    await lookLike('covers');
    await page.reload();
    await page.locator('.forum-tabs').waitFor();
    await openBook(page, 'A built-in book');
    const reply = posts(page).filter({ hasText: 'Thank you.' });
    await reply.waitFor();
    assert.equal(await own.getByText('Sent.').count(), 0);
    await reply.getByRole('button', { name: 'Reply' }).click();
    await reply.locator('textarea').fill('You’re welcome.');
    await shot('reply');
    await reply.getByRole('button', { name: 'Post publicly' }).click();
    await page.locator('#modal input').fill('readers');
    await press(page, 'Continue');
    await posts(page).filter({ hasText: 'You’re welcome.' }).getByText('Sent.').waitFor();
    assert.deepEqual((await hears((messages) => messages.length === 4)).find((m) => m.text === 'You’re welcome.')?.author, key);
    step('Kept after a reload, with the answer, and replied to it');

    // Books with messages are easy to find.
    await page.evaluate(() => (location.hash = ''));
    const talked = page.locator('.home section', { hasText: 'What people talk about' });
    await talked.locator('.card').waitFor();
    assert.equal(await talked.locator('.card').count(), 1);
    await shot('home');
    await lookLike('conversation');
    await page.evaluate(() => (location.hash = '#browse'));
    await page.locator('.topic').nth(1).waitFor();
    // The browser draws a row a moment after it is there, and only then has a text for it.
    await page
      .locator('.topic')
      .first()
      .filter({ hasText: /A built-in book[\s\S]*Ada: You’re welcome\./ })
      .waitFor();
    assert.equal(await page.locator('.topic').count(), books.length);
    await shot('conversation');

    // Taken back, here and for others.
    await page.locator('.topic').first().click();
    await own.getByRole('button', { name: 'Delete' }).click();
    await press(page, 'Delete message');
    await page.getByText('Who keeps the books?').waitFor();
    await page.locator('#modal input').fill('readers');
    await press(page, 'Continue');
    await page.locator('#modal').waitFor({ state: 'hidden' });
    await own.waitFor({ state: 'detached' });
    await hears((messages) => !messages.some((m) => m.text.startsWith('It does.')));
    step('Deleted a message');

    // On a phone, with the key from the file.
    const phone = await program.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: engine !== 'firefox',
      serviceWorkers: 'block',
    });
    const small = await visitor(phone, address);
    await press(small, 'Continue without email');
    await shot('phone-name', small);
    await small.locator('#modal input[type=file]').setInputFiles({ name: 'other.txt', mimeType: 'text/plain', buffer: Buffer.from('Key: none') });
    await small.getByText('That file has no key in it.').waitFor();
    await small.locator('#modal input[type=file]').setInputFiles(file);
    await small.locator('.profile-head h1', { hasText: 'Ada' }).waitFor();
    await small.evaluate(() => (location.hash = '#forum/communities'));
    await join_(small, community, /messages? about files/);
    await shot('phone-people', small);
    await openBook(small, 'A built-in book');
    // A deleted post takes its thread along.
    await posts(small).filter({ hasText: 'Does the scan have every page?' }).waitFor();
    assert.equal(await posts(small).count(), 1);
    await small.locator('.talk > .compose textarea').fill('From my phone.');
    await small.locator('.talk > .compose').scrollIntoViewIfNeeded();
    await shot('phone', small);
    assert.equal(await small.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    await phone.close();
    step('The same name on a phone');
    return { file, key };
  };
  const { file, key } = await run().catch(async (error: unknown) => {
    await shot('failed');
    throw error;
  });

  if (engine === 'chrome') {
    // An account service that lives where the app does, with a real node for the profiles.
    const { rpc, off } = await serverOn(host);
    const { origin, host: serviceHost } = new URL(address);
    const service = new AccountService({ origin, node: new URL(rpc).origin, token: rpc.split('/').at(-1) });
    const PICTURE = 'https://pictures.test/rosa.png';
    const member = async () => {
      const own = await program.newContext({ viewport: { width: 1280, height: 860 }, serviceWorkers: 'block' });
      await own.route(/\/(?:account\/\w+|\.well-known\/bitsocial-account)$/, async (route) => {
        const request = route.request();
        const { status, body } = service.answer(
          request.method(),
          new URL(request.url()).pathname,
          request.postData() ?? '',
          (await request.headerValue('authorization')) ?? '',
        );
        await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
      });
      await own.route(PICTURE, (route) => route.fulfill({ contentType: 'image/png', path: join(home, 'public/icon-192.png') }));
      return visitor(own, address);
    };
    const sign = async (tab: Page, button: string, fields: Record<string, string>) => {
      await press(tab, button);
      await tab.locator('#modal summary', { hasText: 'Account service: rpc.bitsocialforge.com' }).click();
      await tab.locator('#modal').getByLabel('Address').fill(serviceHost);
      for (const [name, value] of Object.entries(fields)) await tab.locator(`#modal input[name=${name}]`).fill(value);
      await tab.locator('#modal').getByRole('button', { name: button, exact: true }).click();
    };
    const login = { email: 'rosa@example.com', password: 'correct horse battery' };
    const rosa = await member();
    const signs = async () => {
      await sign(rosa, 'Sign up', { name: 'Rosa', ...login });
      await rosa.locator('#modal h2', { hasText: 'Save your key' }).waitFor();
      await shot('signed-up', rosa);
      const [kept] = await Promise.all([rosa.waitForEvent('download'), press(rosa, 'Save my key')]);
      assert.equal(kept.suggestedFilename(), 'Rosa key.txt');
      await rosa.locator('#modal').waitFor({ state: 'hidden' });
      await rosa.getByText(`${serviceHost} keeps it online day and night.`).waitFor({ timeout: 60_000 });
      await rosa.locator('#me', { hasText: 'Rosa' }).waitFor();
      await press(rosa, 'Edit profile');
      await rosa.locator('.profile-form textarea[name=about]').fill('Letters and pamphlets.');
      await rosa.locator('.profile-form input[name=picture]').fill(PICTURE);
      await press(rosa, 'Save');
      await rosa.locator('.profile-head .about', { hasText: 'Letters and pamphlets.' }).waitFor();
      await rosa.locator('.profile-head img.badge').waitFor();
      await rosa.locator('#notes textarea').fill('I have the 1918 pamphlets.');
      await press(rosa, 'Post publicly');
      await rosa.locator('#notes .notes', { hasText: '1918 pamphlets' }).waitFor({ timeout: 60_000 });
      await rosa.getByText(/^Joined /).waitFor();
      await shot('profile', rosa);
      step('Signed up with an email, and has a profile with a picture and a note');

      const elsewhere = await member();
      await sign(elsewhere, 'Log in', login);
      await elsewhere.locator('.profile-head h1', { hasText: 'Rosa' }).waitFor({ timeout: 60_000 });
      await elsewhere.locator('.profile-head .about', { hasText: 'Letters and pamphlets.' }).waitFor();
      await elsewhere.locator('#notes .notes', { hasText: '1918 pamphlets' }).waitFor({ timeout: 60_000 });
      await press(elsewhere, 'Log out');
      await elsewhere.locator('#modal').getByRole('button', { name: 'Log out', exact: true }).click();
      await elsewhere.getByRole('heading', { name: 'Your profile', level: 1 }).waitFor();
      assert.ok(!(await elsewhere.evaluate(() => JSON.stringify({ ...localStorage }))).includes('privateKey'), 'the key left with the account');
      assert.ok(!service.heard.join('\n').includes(login.password), 'the service got the password');
      step('Logged in somewhere else, found the same profile, and logged out');
    };
    await signs().catch(async (error: unknown) => {
      await shot('failed-account', rosa);
      throw error;
    });

    // Somebody without an account follows the guide to a node of their own.
    const small = await program.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
    // How many more times somebody gets through to that node.
    let left = Infinity;
    const { hostname, port } = new URL(rpc);
    const way = createServer((socket) => {
      socket.on('error', () => {});
      if (left-- <= 0) return void socket.destroy();
      const node = connect(Number(port), hostname).on('error', () => socket.destroy());
      socket.pipe(node).pipe(socket);
    }).listen(0, hostname);
    await once(way, 'listening');
    const nodeAddress = rpc.replace(/:\d+\//, `:${(way.address() as AddressInfo).port}/`);
    const ida = await visitor(small, address);
    const guided = async () => {
      const guide = ida.locator('#modal .own-node');
      await press(ida, 'How that works');
      await guide.getByText('You need a name first.').waitFor();
      await guide.getByRole('button', { name: 'Continue without email' }).click();
      await ida.locator('#modal input[name=name]').fill('Ida');
      await press(ida, 'Make my name and save the key');
      await press(ida, 'I’ve saved it');
      await press(ida, 'Make one');
      await press(ida, 'On your own Bitsocial node');
      await guide.locator('select').first().selectOption('other');
      await guide.getByText('tailscale serve --bg 9138').waitFor();
      await shot('own-node', ida);
      assert.equal(await ida.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
      const tries = async (typed: string, answer: RegExp) => {
        await guide.locator('input[name=own-node]').fill(typed);
        await press(ida, 'Make my profile there');
        await guide.locator('.error', { hasText: answer }).waitFor();
      };
      await tries('ws://192.168.1.20:9138/key', /isn’t a complete address/);
      await tries(rpc.replace(/\/[^/]*$/, '/wrong'), /that you copied the whole address/);
      await tries('ws://localhost:9/key', /Your node didn’t answer/);
      await shot('own-node-problem', ida);
      // It answers once, and is gone when the profile should go there.
      left = 1;
      await tries(nodeAddress, /the profile couldn’t be put there/);
      await press(ida, 'Close');
      await ida.getByText('Your node didn’t answer, so your profile may not be there yet.').waitFor();
      left = Infinity;
      await press(ida, 'Try again');
      await guide.locator('input[name=own-node]').fill(nodeAddress);
      await press(ida, 'Make my profile there');
      await ida.locator('#modal').waitFor({ state: 'hidden', timeout: 60_000 });
      await ida.getByText('Your own Bitsocial node keeps it online.').waitFor();
      await ida.getByText(/^Joined /).waitFor();
      await shot('own-node-done', ida);
      step('Made a profile on a node of their own with the guide, after three wrong addresses and one that was gone');

      await press(ida, 'Delete it');
      await ida.locator('#modal').getByRole('button', { name: 'Delete' }).click();
      await ida.locator('#modal').waitFor({ state: 'hidden', timeout: 60_000 });
      left = 0;
      await press(ida, 'Make one');
      await press(ida, 'On your own Bitsocial node');
      await ida.getByText('Your node didn’t answer, so your profile may not be there yet.').waitFor({ timeout: 60_000 });
      await ida.getByText('so nothing has moved').waitFor();
      await shot('own-node-gone', ida);
      left = Infinity;
      await press(ida, 'Try again');
      await ida.getByText('Your own Bitsocial node keeps it online.').waitFor({ timeout: 60_000 });
      await ida.getByText('so nothing has moved').waitFor({ state: 'hidden' });
      step('Their node was gone for a moment, and trying again made the profile there');
    };
    await guided().catch(async (error: unknown) => {
      await shot('failed-own-node', ida);
      throw error;
    });
    await small.close();
    way.close();

    // The Mac app takes the key as its profile, and writes under the same name.
    const profile = join(temp, 'mac');
    const folder = join(temp, 'catalogue');
    for (const path of [profile, folder]) mkdirSync(path);
    for (const [name, data] of catalogue) writeFileSync(join(folder, name.replace('.part', '.json.gz')), data);
    await desktop(
      profile,
      null,
      async ({ page: mac, capture }) => {
        await mac.evaluate(() => document.querySelector<HTMLElement>('#settings')?.click());
        await press(mac, 'Change connections');
        await mac.locator('#modal input[name=node]').fill(rpc);
        await press(mac, 'Save');
        await mac.locator('#modal').waitFor({ state: 'hidden' });
        await mac.locator('#nav [data-value=forum]').click();
        await mac.locator('.forum-tabs button', { hasText: 'Communities' }).click();
        await join_(mac, community, /messages? about files/);
        await mac.locator('#me').click();
        await press(mac, 'Continue without email');
        await mac.locator('#modal input[type=file]').setInputFiles(file);
        await mac.locator('.profile-head h1', { hasText: 'Ada' }).waitFor();
        await press(mac, 'Make one');
        await press(mac, 'On your own Bitsocial node');
        await mac.getByText('Your own Bitsocial node keeps it online.').waitFor({ timeout: 60_000 });
        await capture('talk-people');
        await openBook(mac, 'A built-in book');
        await posts(mac).filter({ hasText: 'Does the scan have every page?' }).waitFor();
        await mac.locator('.talk > .compose textarea').fill('Now from my Mac.');
        await press(mac, 'Post publicly');
        await mac.locator('#modal input').fill('readers');
        await capture('talk-question');
        await press(mac, 'Continue');
        await posts(mac).filter({ hasText: 'Now from my Mac.' }).getByText('Sent.').waitFor();
        await capture('talk');
        const seen = (await hears((messages) => messages.some((m) => m.text === 'Now from my Mac.'))).find((m) => m.text === 'Now from my Mac.');
        assert.equal(seen?.author, key);
      },
      { only: open, catalogue: folder },
    );
    await off();
    step('The same key in the Mac app, with a profile');
  }
  assert.deepEqual(problems, []);
} finally {
  await browser?.close();
  web?.close();
  await outside.close();
  await allOff();
}
