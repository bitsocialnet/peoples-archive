import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { _electron } from 'playwright-core';
import type { ElectronApplication, Locator, Page } from 'playwright-core';

import type { Private } from '../src/kubo.ts';

export type Session = { client: ElectronApplication; page: Page; capture: (name: string) => Promise<unknown> };
export type Connection = { directory: string; rpc: string };

export const output = resolve(import.meta.dirname, '../../local/desktop');
export const app = join(output, 'People’s Archive-darwin-arm64/People’s Archive.app');
export const executablePath = join(app, 'Contents/MacOS/People’s Archive');

// The private-network tests run without the built-in catalogue, so every book
// they see came from their own indexers. `catalogue: true` keeps it, and a folder replaces it. Only
// `online: true` lets Electron itself out, which is how covers arrive.
export async function desktop(
  profile: string,
  config: Connection | null,
  run: (session: Session) => Promise<void>,
  { catalogue = false, online = false, only }: { catalogue?: boolean | string; online?: boolean; only?: Private } = {},
): Promise<void> {
  const client = await _electron.launch({
    executablePath,
    args: [
      '--user-data-dir=' + profile,
      ...(online ? [] : ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--proxy-server=http://127.0.0.1:1', '--proxy-bypass-list=<-loopback>']),
    ],
    env: {
      HOME: profile,
      TMPDIR: profile,
      PATH: '/usr/bin:/bin',
      LANG: 'en_US.UTF-8',
      ...(config ? { PA_CONNECTION: JSON.stringify(config) } : {}),
      ...(catalogue !== true && { PA_CATALOGUE: catalogue || '' }),
      ...(only && { PA_PRIVATE: JSON.stringify(only) }),
    },
    timeout: 20000,
  });
  const errors: string[] = [];
  const screens = join(output, 'screens');
  mkdirSync(screens, { recursive: true });
  let page: Page | undefined;
  const capture = async (name: string) => page?.screenshot({ path: join(screens, name + '.png'), animations: 'disabled', scale: 'css' });
  try {
    assert.equal(await client.evaluate(({ app }) => app.getPath('userData')), profile);
    assert.equal(await client.evaluate(() => process.env.PA_CONNECTION), undefined);
    page = await client.firstWindow({ timeout: 14000 });
    page.setDefaultTimeout(35000);
    page.on('pageerror', (error) => errors.push(error.message.slice(0, 200)));
    page.on('console', (message) => {
      // Covers are links to archive.org, which most tests can't reach.
      if (message.type() === 'error' && !message.location().url.startsWith('https://archive.org/cors/')) errors.push(message.text().slice(0, 200));
    });
    await page.waitForLoadState('domcontentloaded');
    assert.equal(await page.evaluate(() => typeof (window as { require?: unknown }).require), 'undefined');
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

// Which of these parts are too wide for the window.
export const overflowing = (page: Page, ids: string[]): Promise<string[]> =>
  page.evaluate(
    (names) =>
      names.filter((id) => {
        const node = document.getElementById(id);
        return node && node.scrollWidth > node.clientWidth + 1;
      }),
    ids,
  );
export async function resize({ client, page }: Session, width: number, height: number): Promise<void> {
  await client.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setSize(w, h), [width, height]);
  await page.waitForFunction((w) => window.innerWidth === w, width);
}
export const buttons =
  (page: Page) =>
  (name: string): Locator =>
    page.getByRole('button', { name, exact: true });
