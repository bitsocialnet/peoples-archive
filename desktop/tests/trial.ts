// Start the optional private trial exactly as a user would, with no supplied
// connection at all. Verify a different edition, quit and reopen offline.
import { mkdtempSync, realpathSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { remembered, tour } from './appearance.ts';
import { buttons, desktop } from './client.ts';

const profile = mkdtempSync(join(realpathSync(tmpdir()), 'pa-trial-'));
const checkClean = () => {
  assert.equal(
    readdirSync(profile).some((f) => f.startsWith('pa-net-')),
    false,
  );
  assert.deepEqual(readdirSync(join(profile, 'library')).sort(), ['books', 'catalogue.json']);
};
try {
  await desktop(profile, null, async (session) => {
    const { page, capture } = session;
    const button = buttons(page);
    const trial = button('Start private trial');
    await trial.waitFor();
    assert.equal(await page.locator('.book').count(), 0);
    await capture('welcome');
    await trial.click();
    await page.locator('.welcome .now').waitFor();
    await capture('starting');
    await page.getByText('Bitsocial connected', { exact: true }).waitFor({ timeout: 80000 });
    assert.equal(await page.locator('.book').count(), 3);
    await button('Bitsocial connected').click();
    await page.getByText('Private trial', { exact: true }).waitFor();
    await button('Close').click();
    await tour(session);
    console.log('Five layouts, three navigation styles, built-in and custom themes');
    await page.locator('#query').fill('Shelley 1818');
    const select = page.locator('#source');
    assert.equal(await select.locator('option').count(), 2);
    await select.selectOption({ label: 'Riverbank Books' });
    await button('Download with BitTorrent').click();
    await button('Read book').waitFor();
    const books = join(profile, 'library/books');
    const files = readdirSync(books);
    assert.equal(files.length, 1);
    const dir = join(books, files[0]);
    const file = readFileSync(join(dir, 'book.txt'));
    assert.equal(createHash('sha256').update(file).digest('hex'), '85a886149fa00299886418735122ffe3948bd9c1a14d9c501047787b5067db88');
    const { record, downloaded } = JSON.parse(readFileSync(join(dir, 'source.json'), 'utf8')) as { record: { raw: string }; downloaded: number };
    const { content } = JSON.parse(record.raw) as { content: string };
    assert.equal((JSON.parse(content) as { name: string }).name, 'Riverbank Books');
    // Two publishers seed this edition, so BitTorrent can deliver a block twice.
    assert.ok(downloaded >= file.length);
    console.log('Private trial · 1818 Frankenstein from Riverbank Books ·', file.length, 'verified bytes');
  });
  checkClean();
  await desktop(profile, null, async (session) => {
    const { page } = session;
    await page.getByText('Saved collections', { exact: true }).waitFor();
    await remembered(session);
    assert.equal(await page.getByRole('button', { name: 'Share book', exact: true }).count(), 0);
    await page.getByRole('button', { name: 'Read book', exact: true }).click();
    await page.locator('#body-start').waitFor();
    assert.match(await page.locator('#body-start').innerText(), /1818 edition/);
  });
  checkClean();
  console.log('PASS · in-app trial · cold start, selected secondary source and offline restart');
} finally {
  rmSync(profile, { recursive: true, force: true });
}
