// Drive the packaged application through visible controls, never mock IPC or
// supply a book/search result to the renderer. The fixture acts only as a peer.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Locator } from 'playwright-core';
import { createHash } from 'node:crypto';
import { createInterface } from 'node:readline';
import { buttons, desktop, overflowing, resize } from './client.ts';
import type { Connection, Session } from './client.ts';

const [profile, mode] = process.argv.slice(2);
const lines = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
const receive = async (): Promise<unknown> => JSON.parse(String((await lines.next()).value));
async function report(event: string, data: object = {}) {
  process.stdout.write(JSON.stringify({ event, ...data }) + '\n');
  const reply = (await receive()) as { ok: boolean };
  assert.equal(reply.ok, true);
}
const savedAt = join(profile, 'library/books');
const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const pin = 'a94b1be5cf19ad0b9965577b86f683f8ee898bb8b0effe964bbd7421cd80abb5';

async function exercise(session: Session) {
  const { page, capture } = session;
  const button = buttons(page);
  const search = page.locator('#query');
  const card = page.locator('#detail');
  const results = page.locator('#results .book');
  const expectText = async (locator: Locator, text: string) => assert.ok((await locator.innerText()).includes(text), text);
  const read = async () => {
    await button('Read book').click();
    await page.locator('#body-start').waitFor();
    await expectText(page.locator('#body-start'), 'photo-reprint of');
    await expectText(page.locator('#body-start'), 'THE MODERN PROMETHEUS');
    await button('Find in book').click();
    await page.locator('#find').fill('the origin of the story');
    assert.match(await page.locator('#matches').innerText(), /^1 of [1-9]/);
    await button('Close find').click();
    await button('Original layout').click();
    await expectText(page.locator('#body-start'), 'THE MODERN PROMETHEUS');
    await button('Reading layout').click();
    await button('Increase type size').click();
    await button('Start of book').click();
    await capture(mode === 'offline' ? 'offline-reading' : 'reading');
    await button('Library').click();
  };
  if (mode === 'offline') {
    await page.getByText('Saved collections', { exact: true }).waitFor();
    await expectText(page.locator('#heading'), 'On this Mac');
    assert.equal(await results.count(), 1);
    await capture('saved');
    await read();
    await page.locator('#nav [data-value=browse]').click();
    await search.fill('1818');
    assert.equal(await results.count(), 1);
    await report('offline', { saved: 1 });
    return;
  }
  await page.getByText('Bitsocial connected', { exact: true }).waitFor({ timeout: 30000 });
  assert.equal(await results.count(), 3);
  assert.deepEqual(readdirSync(savedAt), []);
  assert.equal(await page.locator('.publisher').count(), 3);
  assert.equal(await page.locator('.publisher .verified').count(), 2);
  assert.equal(await page.locator('.publisher .unavailable').count(), 1);
  await expectText(page.locator('#footer'), '2 of 3 collections online');
  await capture('browse');
  await page.locator('#nav [data-value=collections]').click();
  const gone = page.locator('.collection', { hasText: 'First Editions' });
  await expectText(gone, 'can’t be fetched');
  assert.equal(await gone.getByRole('button').count(), 0);
  assert.equal(await page.locator('.collection:not(.away)[data-key^="12D3"]').count(), 2);
  await capture('collections');
  await gone.locator('summary').click();
  await expectText(gone, 'Key of who shared it');
  // The home page counts how many collections list each edition.
  await button('People’s Archive, home').click();
  await expectText(page.locator('.home'), 'How safe is the library?');
  await capture('home');
  await page.locator('#nav [data-value=browse]').click();
  await search.fill('Mary Shelley');
  assert.equal(await results.count(), 2);
  await search.fill('frankenstein 1818');
  assert.equal(await results.count(), 1);
  const select = page.getByRole('combobox', { name: 'Get it from' });
  assert.equal(await select.locator('option').count(), 2);
  await select.selectOption({ label: 'Riverbank Books' });
  await button('Technical details').click();
  await expectText(page.locator('#modal'), 'Riverbank Books');
  await button('Close').click();
  await search.fill('gutenberg 46');
  assert.equal(await results.count(), 1);
  await expectText(card, 'A Christmas Carol');
  await search.fill('Frankenstein 1831');
  assert.equal(await results.count(), 1);
  await results.first().click();
  await expectText(card, 'Gutenberg #42324');
  assert.equal(await select.locator('option').count(), 1);
  assert.equal(await select.locator('option:checked').innerText(), 'Northstar Library');
  await button('Technical details').click();
  await expectText(page.locator('#modal'), pin);
  await capture('source');
  await button('Close').click();
  await capture('search');
  const { width, height } = await page.evaluate(() => ({ width: window.outerWidth, height: window.outerHeight }));
  await resize(session, 970, 650);
  assert.deepEqual(await overflowing(page, ['detail']), []);
  await capture('compact');
  await resize(session, width, height);
  await button('Download with BitTorrent').click();
  await button('Read book').waitFor();
  await expectText(card, '455.0 KB with BitTorrent');
  const names = readdirSync(savedAt);
  assert.equal(names.length, 1);
  const folder = join(savedAt, names[0]);
  const body = readFileSync(join(folder, 'book.txt'));
  assert.equal(digest(body), pin);
  assert.equal(body.length, 465869);
  const { record, downloaded } = JSON.parse(readFileSync(join(folder, 'source.json'), 'utf8')) as {
    record: { snapshot: string; post: string };
    downloaded: number;
  };
  const { books } = JSON.parse(record.snapshot) as { books: { pg: number; v1: string; v2: string; routers: number[] }[] };
  const row = books.find((r) => r.pg === 42324);
  assert.ok(row && !('port' in row) && row.routers.length === 3);
  assert.equal(downloaded, body.length);
  assert.equal(record.snapshot.includes('*** START OF'), false);
  assert.equal(existsSync(join(folder, 'metadata.torrent')), false);
  if (mode === 'successor') {
    await capture('successor');
    await report('received', { post: record.post, bytes: downloaded, sha256: digest(body) });
    return;
  }
  await capture('downloaded');
  await read();
  await report('downloaded', {
    post: record.post,
    v1: row.v1,
    v2: row.v2,
    bytes: downloaded,
    sha256: digest(body),
  });
  // At this point both fixture seeds for this edition have stopped.
  await button('Share book').click();
  await button('Start sharing').click();
  await page.locator('#seed-peer').waitFor();
  await capture('seeding');
  await report('seed');
  await button('Stop').click();
  await page.getByText(/Sharing stopped/).waitFor();
  await expectText(card, '455.0 KB sent');
  // The other book's only seed has also gone away. The collection still exists.
  await search.fill('Dickens 1843');
  assert.equal(await results.count(), 1);
  await button('Download with BitTorrent').click();
  await button('Stop').click();
  await page.getByText('Transfer cancelled.', { exact: true }).waitFor();
  await button('Download with BitTorrent').click();
  await page.getByText(/Nobody who has it answered/).waitFor();
  await capture('missing-seed');
  assert.deepEqual(readdirSync(savedAt), names);
  assert.deepEqual(readdirSync(join(profile, 'library')).sort(), ['books', 'catalogue.json']);
  await report('missing', { pg: 46, saved: 1 });
  await search.fill('42324');
  await button('Share book').click();
  await button('Start sharing').click();
  await page.locator('#seed-peer').waitFor();
  // Quit while the app is seeding. Its staging clone must be gone on exit.
}

try {
  const config = mode === 'offline' ? null : ((await receive()) as Connection);
  if (config) {
    assert.deepEqual(Object.keys(config).sort(), ['directory', 'rpc']);
    assert.deepEqual(readdirSync(profile), []);
  }
  await desktop(profile, config, exercise);
  assert.deepEqual(readdirSync(join(profile, 'library')).sort(), ['books', 'catalogue.json']);
} finally {
  process.stdin.destroy();
}
