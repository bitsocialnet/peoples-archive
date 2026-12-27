// The few steps that every script with a stock pkc-js node repeats.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import PKC from '@pkcprotocol/pkc-js';

export type Node = Awaited<ReturnType<typeof PKC>>;
export type Publication = Awaited<ReturnType<Node['createComment']>>;
type Problem = Error & { code?: string };

export const input = <T>(): T => JSON.parse(readFileSync(0, 'utf8')) as T;
export const complain = (error: Problem): void => console.error(error.code ?? error.name);

// Signs in memory. It has no network and nowhere to store anything.
export const offlineNode = (): Promise<Node> =>
  PKC({
    noData: true,
    ipfsGatewayUrls: [],
    kuboRpcClientsOptions: [],
    pubsubKuboRpcClientsOptions: [],
    httpRoutersOptions: [],
    nameResolvers: [],
    resolveAuthorNames: false,
  });

// A client of one private node on this Mac, and never of anything else.
export async function connect(rpc: string): Promise<Node> {
  assert.match(rpc, /^ws:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{48}$/);
  const node = await PKC({ pkcRpcClientsOptions: [rpc], noData: true });
  node.on('error', complain);
  return node;
}

// Publish and wait for the community's answer.
export async function publish(post: Publication, ms = 24000): Promise<string> {
  const accepted = once(post, 'challengeverification', { signal: AbortSignal.timeout(ms) });
  accepted.catch(() => {});
  await post.publish();
  const [result] = (await accepted) as [{ challengeSuccess: boolean }];
  assert.equal(result.challengeSuccess, true);
  assert.ok(post.cid);
  return post.cid;
}

type Updating = { updatedAt?: number; update: () => Promise<void>; on: (event: 'error', listener: (error: Problem) => void) => unknown };
export async function update(resource: Updating, what: string): Promise<void> {
  resource.on('error', complain);
  await resource.update();
  for (let i = 0; i < 100 && !resource.updatedAt; i++) await delay(150);
  assert.ok(resource.updatedAt, what);
}
