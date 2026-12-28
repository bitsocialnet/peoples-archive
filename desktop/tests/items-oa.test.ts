import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Book } from '../../catalogue/format.ts';
import { Items } from '../src/items.ts';

test('desktop Items downloads, SHA-256 verifies, persists, and reloads direct open-access books', async (t) => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'pa-items-oa-')));
  const origFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = origFetch;
    rmSync(home, { recursive: true, force: true });
  });

  const payload = Buffer.from('Chapter 1. Call me Ishmael.\n', 'utf8');
  const digest = createHash('sha256').update(payload).digest('hex');

  const book: Book = {
    id: 'pg:2701',
    title: 'Moby-Dick',
    author: 'Herman Melville',
    volume: '',
    year: 1851,
    language: 'eng',
    btih: '',
    formats: ['text'],
    files: [
      {
        format: 'text',
        path: 'gutenberg/Moby-Dick.txt',
        bytes: payload.length,
        url: 'https://www.gutenberg.org/ebooks/2701.txt.utf-8',
        sha256: digest,
      },
    ],
  };

  let tamper = true;
  globalThis.fetch = (async () =>
    new Response(tamper ? Buffer.from('corrupted bytes') : payload, {
      status: 200,
      headers: { 'content-length': String(tamper ? 15 : payload.length) },
    })) as unknown as typeof fetch;

  const items = new Items(home, '/unused');
  // Tampered payload MUST fail SHA-256 integrity verification and save nothing.
  await assert.rejects(() => items.download(book, ['gutenberg-list'], 'text', [], () => {}, new AbortController().signal), /integrity/);
  assert.equal(items.rows().length, 0);

  // Valid payload downloads, verifies, writes receipt, and opens cleanly.
  tamper = false;
  const stats = await items.download(book, ['gutenberg-list'], 'text', [], () => {}, new AbortController().signal);
  assert.equal(stats.bytes, payload.length);
  assert.equal(items.rows().length, 1);

  const filePath = await items.open(book.id, 'text');
  assert.equal(readFileSync(filePath, 'utf8'), payload.toString('utf8'));

  // Reloading from disk finds the persisted receipt and validates file integrity.
  const reloaded = new Items(home, '/unused');
  reloaded.load();
  assert.equal(reloaded.damaged, 0);
  assert.equal(reloaded.rows().length, 1);
  assert.equal(await reloaded.open(book.id, 'text'), filePath);

  // Direct open-access books without a BitTorrent swarm cannot be seeded over BitTorrent.
  await assert.rejects(() => reloaded.share(book.id, [], () => {}, new AbortController().signal), /Unknown book/);
});
