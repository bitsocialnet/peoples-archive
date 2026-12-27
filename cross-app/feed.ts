// Optional control. Only a loopback Indexer URL goes in. No People's Archive data.
import assert from 'node:assert/strict';

// The feed provider is a separate, optional checkout. Only what this control uses is described here.
type Skeleton = { items: { commentCid: string }[]; coverage: { communities: number } };
type Api = {
  inject: (request: { method: string; url: string }) => Promise<{ statusCode: number; json: () => Skeleton }>;
  close: () => Promise<void>;
};
type Closing = { close: () => void };
const provider = (file: string) => import(new URL('../../bitsocial-feed-provider/src/' + file, import.meta.url).href) as Promise<unknown>;
const { RankingCache } = (await provider('rankings.ts')) as { RankingCache: new (ms: number) => object };
const { samplePass } = (await provider('sampler.ts')) as { samplePass: (options: object, store: Closing, cache: object) => Promise<{ candidates: number }> };
const { buildServer } = (await provider('server.ts')) as { buildServer: (options: object) => Api };
const { SampleStore } = (await provider('store.ts')) as { SampleStore: new (file: string) => Closing };

const indexerUrl = process.argv[2];
assert.match(indexerUrl, /^http:\/\/127\.0\.0\.1:\d+$/);
const cache = new RankingCache(60_000);
const store = new SampleStore(':memory:');
const api = buildServer({ cache, providerName: 'local-trial', providerVersion: '0.1.0' });
try {
  const { candidates } = await samplePass({ indexerUrl, candidateMaxPages: 2, candidateWindow: 'all' }, store, cache);
  const feed = await api.inject({ method: 'GET', url: '/v0/skeleton?scope=all&algorithm=best&limit=10' });
  assert.equal(feed.statusCode, 200);
  const { items, coverage } = feed.json();
  assert.equal(candidates, 2);
  assert.equal(coverage.communities, 2);
  assert.equal(items.length, candidates);
  process.stdout.write(JSON.stringify(items.map((item) => item.commentCid)));
} finally {
  await api.close();
  store.close();
}
