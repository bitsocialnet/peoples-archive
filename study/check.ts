// The study page, offline, in one browser that Playwright has installed.
//
//   node study/check.ts chromium|firefox|webkit
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import playwright from 'playwright-core';

const [engine] = process.argv.slice(2);
assert.ok(engine === 'chromium' || engine === 'firefox' || engine === 'webkit', 'Expected chromium, firefox or webkit');
assert.ok(existsSync('study/index.html'), 'Run from the root of People’s Archive');
{
  const browser = await playwright[engine].launch({ headless: true });
  try {
    for (const file of ['study/index.html', 'local/peoples-archive.html'].filter((file) => existsSync(file))) {
      const wide = file.startsWith('local');
      const p = await browser.newPage({ viewport: { width: 1360, height: 940 }, offline: true });
      p.setDefaultTimeout(4500);
      const errors: string[] = [];
      const network: string[] = [];
      p.on('pageerror', (e) => errors.push(String(e)));
      p.on('request', (req) => {
        if (!req.url().startsWith('file:')) network.push(req.url());
      });
      const start = Date.now();
      await p.goto(pathToFileURL(resolve(file)).href);
      console.log(engine, file, 'loaded', Date.now() - start, 'ms', await p.locator('#coverage').textContent(), errors);
      const lines = p.locator('.result');
      assert.deepEqual(errors, []);
      // The December bulk catalogue also has a contributor named Frankenstein.
      assert.equal(await lines.count(), wide ? 10 : 9);
      if (wide) assert.match(await lines.last().innerText(), /California March Song/);
      assert.equal(await p.locator('#links a').count(), 2);
      assert.equal(
        await p.locator('#links a').last().getAttribute('href'),
        'https://en.wikisource.org/wiki/Frankenstein,_or_the_Modern_Prometheus_(First_Edition,_1818)',
      );
      await lines.nth(1).click();
      assert.match(await p.locator('#edition').innerText(), /1831/);
      await p.locator('#note').fill('Compare sources');
      await lines.first().click();
      assert.equal(await p.locator('#note').inputValue(), '');
      await lines.nth(1).click();
      await p.locator('#save').click();
      await p.reload();
      await p.locator('#saved').click();
      assert.equal(await lines.count(), 1);
      assert.equal(await p.locator('#note').inputValue(), 'Compare sources');
      await p.locator('#all').click();
      const times: number[] = [];
      for (const text of ['Dante', 'Austen', 'Frankenstein', 'Divina Commedia', 'Frankenstein 1831', 'Frankenstein']) {
        const t = await p.evaluate((text) => {
          const el = document.querySelector<HTMLInputElement>('#query');
          if (!el) throw Error('no search field');
          el.value = text;
          const t = performance.now();
          el.dispatchEvent(new Event('input'));
          return performance.now() - t;
        }, text);
        times.push(Math.round(t * 10) / 10);
        assert.ok((await lines.count()) > 0);
      }
      console.log('search milliseconds', times);
      await p.locator('#query').fill('#41445');
      assert.equal(await lines.count(), 1);
      await p.locator('#query').fill('Frankenstein');
      await p.selectOption('#source', 'ws');
      assert.equal(await lines.count(), 3);
      await p.selectOption('#format', 'Metadata');
      assert.equal(await lines.count(), 1);
      assert.match(await lines.first().innerText(), /1823/);
      await p.selectOption('#source', 'pg');
      assert.equal(await lines.count(), 0);
      await p.selectOption('#format', 'Sound');
      assert.equal(await lines.count(), wide ? 3 : 2);
      await p.selectOption('#format', '');
      await p.selectOption('#language', 'fr');
      assert.equal(await lines.count(), 3);
      await p.selectOption('#source', '');
      await p.selectOption('#language', '');
      await p.setViewportSize({ width: 375, height: 812 });
      assert(await p.evaluate(() => document.documentElement.scrollWidth <= 375));
      await lines.first().click();
      assert(await p.isVisible('#back'));
      assert(await p.evaluate(() => document.documentElement.scrollWidth <= 375));
      await p.locator('#back').click();
      await p.locator('#query').fill('___x-no-such-entry___');
      assert.equal(await lines.count(), 0);
      await p.locator('.empty button').click();
      if (wide) {
        await p.locator('#more').click();
        assert.equal(await lines.count(), 60);
      }
      assert.deepEqual(errors, []);
      assert.deepEqual(network, []);
      await p.close();
      console.log('PASS');
    }
  } finally {
    await browser.close();
  }
}
