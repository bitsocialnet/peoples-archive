// Change every appearance setting through the visible controls of the packaged app.
import assert from 'node:assert/strict';
import type { ElectronApplication, Page } from 'playwright-core';
import { buttons, overflowing, resize } from './client.ts';
import type { Session } from './client.ts';

const layouts = {
  Conversation: 'conversation',
  'List with filters': 'list',
  Table: 'table',
  Shelves: 'shelves',
  'Covers and details': 'covers',
};
const colour = (page: Page, name: string) => page.evaluate((key) => document.documentElement.style.getPropertyValue(key), '--' + name);
// The height of a one-word title shows whether that word was broken across lines.
const titleLines = (page: Page) =>
  page.locator('#detail h2').evaluate((node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
  });
const fonts = (page: Page) =>
  page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replaceAll('"', ''));
  });

const menuSettings = (client: ElectronApplication) =>
  client.evaluate(({ Menu }) => {
    const app = Menu.getApplicationMenu()?.items[0];
    app?.submenu?.items.find((item) => item.label === 'Settings…')?.click();
  });

export async function tour(session: Session): Promise<void> {
  const { client, page, capture } = session;
  const button = buttons(page);
  const radio = (name: string) => page.getByRole('radio', { name, exact: true });
  const settings = () => menuSettings(client);
  assert.deepEqual((await fonts(page)).sort(), ['Instrument Sans', 'Newsreader']);
  assert.equal(await page.locator('#view').getAttribute('data-view'), 'covers');
  await capture('layout-covers');

  // Every layout with every navigation style, at the smallest window and the usual one.
  for (const [label, view] of Object.entries(layouts)) {
    await settings();
    await page.locator('.layouts .pick', { hasText: label }).click();
    assert.equal(await page.locator('#view').getAttribute('data-view'), view);
    assert.ok((await page.locator('#results .book').count()) >= 3, view);
    for (const nav of ['Top bar', 'Wide sidebar', 'Sidebar']) {
      await radio(nav).check();
      for (const size of [
        [970, 650],
        [1240, 814],
      ]) {
        await resize(session, size[0], size[1]);
        const wide = await overflowing(page, ['detail', 'results', 'facets', 'bar', 'toolbar', 'tools']);
        assert.deepEqual(wide, [], [view, nav, size].join(' '));
        const title = page.locator('#detail h2');
        if ((await title.isVisible()) && (await title.innerText()) === 'Frankenstein') assert.equal(await titleLines(page), 1, [view, nav, size].join(' '));
      }
    }
    await button('Close settings').click();
    await capture('layout-' + view);
    if (view === 'shelves') {
      // The large book sits above the shelves, so a choice further down must bring it back.
      const scrolled = () => page.locator('#view').evaluate((node) => node.scrollTop);
      await page.locator('.shelf .book').last().scrollIntoViewIfNeeded();
      assert.ok((await scrolled()) > 0);
      await page.locator('.shelf .book').last().click();
      assert.equal(await scrolled(), 0);
    }
  }

  // Signed messages from the trial's three readers, joined to the editions they cite.
  await settings();
  await page.locator('.layouts .pick', { hasText: 'Conversation' }).click();
  await button('Close settings').click();
  await page.locator('.topic', { hasText: '1818' }).click();
  // Each community answers in its own time.
  await page.locator('.talk .by b', { hasText: 'Trial reader 2' }).waitFor({ timeout: 60_000 });
  assert.deepEqual(await page.locator('.talk .by b').allInnerTexts(), ['Trial reader 1', 'Trial reader 2']);
  await button('Gutenberg #42324').click();
  assert.match(await page.locator('#detail header').innerText(), /1831/);
  assert.deepEqual(await page.locator('.talk .by b').allInnerTexts(), ['Trial reader 2']);

  // Built-in themes, then one of our own with colours that cannot be read together.
  await settings();
  await radio('Dark').check();
  await radio('Pine').check();
  assert.equal(await colour(page, 'ground'), '#10201b');
  await button('Close settings').click();
  await page.locator('.topic', { hasText: '1818' }).click();
  await capture('dark-pine');
  await settings();
  await button('New theme').click();
  await page.locator('#theme-name').fill('Harbour');
  await page.getByLabel('Navigation').fill('#0b3c49');
  await page.locator('.colour', { hasText: 'Page' }).locator('input').fill('#f4efe6');
  await page.getByLabel('Panels').fill('#e9e1d3');
  await page.locator('.colour', { hasText: 'Text' }).locator('input').fill('#efe9dd');
  assert.equal(await colour(page, 'band'), '#0b3c49');
  assert.notEqual(await colour(page, 'ink'), '#efe9dd');
  await page.locator('#adjusted').waitFor();
  await radio('Wide sidebar').check();
  await capture('custom-theme');
  await page.keyboard.press('Escape');
}

// After a restart, the same choices apply before anything else is drawn.
export async function remembered({ client, page, capture }: Session): Promise<void> {
  assert.equal(await colour(page, 'band'), '#0b3c49');
  assert.equal(await page.locator('html').getAttribute('data-nav'), 'sidebar');
  assert.equal(await page.locator('#view').getAttribute('data-view'), 'conversation');
  await capture('remembered');
  // Settings also open over a book, so a theme can be chosen while reading.
  await page.getByRole('button', { name: 'Read book', exact: true }).click();
  await menuSettings(client);
  await page.getByRole('radio', { name: 'Stone', exact: true }).check();
  assert.equal(await colour(page, 'band'), (await page.evaluate(() => document.documentElement.style.colorScheme === 'dark')) ? '#0b0b0a' : '#1a1a19');
  await capture('reading-settings');
  await page.keyboard.press('Escape');
  assert.ok(await page.locator('#reader').isVisible());
  await page.getByRole('button', { name: 'Library', exact: true }).click();
}
