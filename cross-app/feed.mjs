// Optional control. Only a loopback Indexer URL goes in. No People's Archive data.
import assert from 'node:assert/strict';
import { RankingCache } from '../../bitsocial-feed-provider/src/rankings.ts';
import { samplePass } from '../../bitsocial-feed-provider/src/sampler.ts';
import { buildServer } from '../../bitsocial-feed-provider/src/server.ts';
import { SampleStore } from '../../bitsocial-feed-provider/src/store.ts';

const indexerUrl = process.argv[2];
assert.match(indexerUrl, /^http:\/\/127\.0\.0\.1:\d+$/);
const cache = new RankingCache(60_000);
const store = new SampleStore(':memory:');
const api = buildServer({ cache, providerName: 'local-trial', providerVersion: '0.1.0' });
try {
  const { candidates } = await samplePass(
    { indexerUrl, candidateMaxPages: 2, candidateWindow: 'all' },
    store,
    cache,
  );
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
