// Run from the repo root, pointing at a project with an installed Playwright + browser.
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const [engine, project, shots] = process.argv.slice(2);
const runner = createRequire(resolve(project, 'package.json'))('playwright')[engine];

(async () => {
  const browser = await runner.launch({ headless: true });
  try {
    const page = await browser.newPage({ offline: true, viewport: { width: 1360, height: 940 } });
    const url = pathToFileURL(resolve('cross-app/index.html')).href;
    const external = [],
      errors = [];
    page.setDefaultTimeout(4500);
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('request', (req) => {
      if (req.url() !== url) external.push(req.url());
    });
    await page.goto(url);
    const count = async (expected) => assert.equal(await page.locator('article').count(), expected);
    const state = async (width) => {
      await page.setViewportSize({ width, height: width > 900 ? 940 : 844 });
      await page.evaluate(() => document.fonts.ready);
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        'overflow at ' + width,
      );
    };
    const screen = async (name) => {
      if (shots) await page.screenshot({ fullPage: true, path: resolve(shots, engine + '-' + name + '.png') });
    };
    await count(3);
    await screen('wide');
    await page.locator('#about').click();
    assert.ok(await page.locator('#method').isVisible());
    await page.keyboard.press('Escape');
    assert.ok(!(await page.locator('#method').isVisible()));
    await page.getByText('First reading', { exact: true }).click();
    await count(2);
    assert.ok(!(await page.locator('article').last().innerText()).includes('I disagree'));
    await page.getByText('After shutdown', { exact: true }).first().click();
    await count(3);
    await page.getByLabel('Gothic literature', { exact: true }).uncheck();
    await count(2);
    assert.doesNotMatch(await page.locator('#messages').innerText(), /5chan/);
    await page.getByLabel('Textual criticism', { exact: true }).uncheck();
    await count(0);
    assert.ok(await page.locator('#show').isVisible());
    await page.locator('#show').click();
    await page.getByLabel('Textual criticism', { exact: true }).uncheck();
    await count(1);
    assert.match(await page.locator('article').innerText(), /5chan/);
    assert.match(await page.locator('article').innerText(), /at Gutenberg #42324/);
    await page.getByText('From the 1818 thread').click();
    await count(1);
    assert.equal(await page.locator('#source').getAttribute('href'), 'https://www.gutenberg.org/ebooks/41445');
    await page.locator('#file summary').click();
    assert.match(await page.locator('#headings').innerText(), /Line 78/);
    await page.getByText('View record').click();
    assert.match(await page.locator('.record').innerText(), /Thread alias/);
    await state(375);
    await screen('record');
    await page.getByLabel('Textual criticism', { exact: true }).check();
    await page.getByText('Read the reply about 1831').click();
    assert.match(await page.locator('#headings').innerText(), /Line 60/);
    assert.equal(await page.locator('#source').getAttribute('href'), 'https://www.gutenberg.org/ebooks/42324');
    await page.locator('#file summary').click();
    await screen('phone');
    await page.getByText('View record').last().click();
    assert.match(await page.locator('.record:visible').innerText(), /I disagree/);
    for (const width of [320, 360, 420, 600, 768, 851, 940, 1024, 1440]) await state(width);
    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
    console.log(
      engine,
      'PASS  both snapshots, two editions, independent filters, cross-thread link, records, 320–1440 px, no external requests',
    );
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
