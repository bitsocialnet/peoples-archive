// Positive control. Only imports upstream Indexer code and a copy of the Discovery text extractor.
// Run 'crawl' while the source communities are live and 'read' in a new process after they exit.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import type { AddressInfo } from 'node:net';
import { harvestComment } from './discovery/harvest.ts';
import type { Wire } from './reader.ts';

// The Indexer is built separately by build-indexer.sh, so its types are only described here.
type Row = { cid: string; parent_cid?: string; title?: string; content?: string; link?: string; community_address: string; raw: string };
type Answer = { posts: Row[]; replies: Row[]; total: number };
type Api = {
  inject: (request: { method: string; url: string }) => Promise<{ statusCode: number; json: () => Answer }>;
  listen: (options: Partial<AddressInfo> & { host: string }) => Promise<string>;
  close: () => Promise<void>;
};
const built = (file: string) => import(new URL('../local/cross/indexer/server/dist/' + file, import.meta.url).href) as Promise<unknown>;
const { buildServer } = (await built('api/server.js')) as { buildServer: () => Promise<Api> };
const { getDb, storedCounts } = (await built('db/index.js')) as {
  getDb: () => { close: () => void };
  storedCounts: () => { communities: number; comments: number };
};

const mode = process.argv[2];
assert.ok(process.env.DB_PATH?.endsWith('/discussions.db'));
const api = await buildServer();
async function request(url: string) {
  const response = await api.inject({ method: 'GET', url });
  assert.equal(response.statusCode, 200);
  return response.json();
}
try {
  if (mode === 'read-relay') {
    assert.ok(!process.env.PKC_RPC_URL);
    const { posts } = await request('/api/posts');
    assert.equal(posts.length, 1);
    const { replies } = await request('/api/posts/' + posts[0].cid);
    assert.equal(replies.length, 1);
    const records = [...posts, ...replies].map((p) => ({ cid: p.cid, original: (JSON.parse(p.raw) as { comment: Wire }).comment }));
    const hits: Record<string, string[]> = {};
    for (const q of ['q=Frankenstein', 'q=42324', 'url=42324', 'q=1831', 'q=correction']) {
      hits[q] = (await request('/api/search?' + q)).posts.map((p) => p.cid);
    }
    process.stdout.write(JSON.stringify({ records, hits }));
  } else if (mode === 'crawl' || mode === 'crawl-relay') {
    assert.match(process.env.PKC_RPC_URL ?? '', /^ws:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{48}$/);
    const { syncCommunities, tick } = (await built('crawler/crawler.js')) as { syncCommunities: (keys: string[]) => void; tick: () => Promise<void> };
    const first = readFileSync(0, 'utf8').trim();
    syncCommunities([first]);
    await tick();
    const { posts } = await request('/api/posts');
    assert.equal(posts.length, 1, 'expected one post in the first community');
    if (mode === 'crawl') {
      const next = [...harvestComment(posts[0]).mentions].filter((k) => k.startsWith('12D3KooW') && k !== first);
      assert.equal(next.length, 1);
      syncCommunities([first, next[0]]);
      await tick();
    }
    const counts = storedCounts();
    console.log('Indexer archived', counts);
    assert.equal(counts.communities, mode === 'crawl' ? 2 : 1);
    assert.equal(counts.comments, mode === 'crawl' ? 4 : 2);
  } else if (mode === 'read') {
    assert.ok(!process.env.PKC_RPC_URL);
    const byTitle = await request('/api/search?q=Frankenstein&replies=false');
    const byUrl = await request('/api/search?site=gutenberg.org');
    const corrections = await request('/api/search?q=correction');
    assert.equal(byTitle.total, 2);
    assert.equal(byUrl.total, 2);
    assert.equal(corrections.total, 1);
    const replies: Row[] = [];
    for (const root of byTitle.posts) {
      const thread = await request('/api/posts/' + root.cid);
      assert.equal(thread.replies.length, 1);
      replies.push(...thread.replies);
    }
    // Let the upstream search compete fairly. Can one ordinary search find both references?
    const text = await request('/api/search?q=42324');
    const link = await request('/api/search?url=42324');
    const both = await request('/api/search?q=42324&url=42324');
    const subject = await request('/api/search?q=Frankenstein');
    const searches = { text, link, both, subject };
    const records = [...byTitle.posts, ...replies].map((row) => ({
      cid: row.cid,
      parentCid: row.parent_cid,
      title: row.title,
      content: row.content,
      link: row.link,
      community: row.community_address,
      original: (JSON.parse(row.raw ?? 'null') as { comment: Wire } | null)?.comment,
    }));
    const hits: Record<string, string[]> = Object.fromEntries(Object.entries(searches).map(([k, v]) => [k, v.posts.map((p) => p.cid)]));
    if (process.env.FEED_NODE) {
      const address = await api.listen({ host: '127.0.0.1', port: 0 });
      const loader = fileURLToPath(new URL('../../bitsocial-feed-provider/node_modules/tsx/dist/esm/index.mjs', import.meta.url));
      const child = fileURLToPath(new URL('feed.ts', import.meta.url));
      const { stdout } = await promisify(execFile)(process.env.FEED_NODE, ['--import', loader, child, address], {
        env: { HOME: process.env.HOME, PATH: process.env.PATH },
        timeout: 15_000,
      });
      hits.best = JSON.parse(stdout) as string[];
      assert.deepEqual(new Set(hits.best), new Set(hits.subject));
    }
    process.stdout.write(JSON.stringify({ records, hits }));
  } else throw Error('Expected crawl or read');
} finally {
  await api.close();
  getDb().close();
}
