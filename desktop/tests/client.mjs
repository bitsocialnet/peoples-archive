import { _electron } from '../../../modelswarm/desktop/node_modules/playwright-core/index.mjs';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';

export const output = resolve(import.meta.dirname, '../../local/desktop');
export const app = join(output, 'People’s Archive-darwin-arm64/People’s Archive.app');
export const executablePath = join(app, 'Contents/MacOS/People’s Archive');

// The private-network tests run without the built-in catalogue, so every book
// they see came from their own indexers. `catalogue: true` keeps it.
export async function desktop(profile, config, run, { catalogue = false } = {}) {
  const client = await _electron.launch({
    executablePath,
    args: [
      '--user-data-dir=' + profile,
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
      '--proxy-server=http://127.0.0.1:1',
      '--proxy-bypass-list=<-loopback>',
    ],
    env: {
      HOME: profile,
      TMPDIR: profile,
      PATH: '/usr/bin:/bin',
      LANG: 'en_US.UTF-8',
      ...(config ? { PA_CONNECTION: JSON.stringify(config) } : {}),
      ...(catalogue ? {} : { PA_CATALOGUE: '' }),
    },
    timeout: 20000,
  });
  const errors = [];
  const screens = join(output, 'screens');
  mkdirSync(screens, { recursive: true });
  let page;
  const capture = (name) =>
    page.screenshot({ path: join(screens, name + '.png'), animations: 'disabled', scale: 'css' });
  try {
    assert.equal(await client.evaluate(({ app }) => app.getPath('userData')), profile);
    assert.equal(await client.evaluate(() => process.env.PA_CONNECTION), undefined);
    page = await client.firstWindow({ timeout: 14000 });
    page.setDefaultTimeout(35000);
    page.on('pageerror', (error) => errors.push(error.message.slice(0, 200)));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text().slice(0, 200));
    });
    await page.waitForLoadState('domcontentloaded');
    assert.equal(await page.evaluate(() => typeof window.require), 'undefined');
    await run({ client, page, capture });
    assert.deepEqual(errors, []);
  } catch (e) {
    if (page) {
      await capture('failed').catch(() => {});
      console.error(
        errors,
        (
          await page
            .locator('body')
            .innerText({ timeout: 2000 })
            .catch(() => '')
        ).slice(0, 600),
      );
    }
    throw e;
  } finally {
    await client.close();
  }
}
