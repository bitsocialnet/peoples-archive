// Reads Bitsocial communities, straight from other people's nodes. It never
// publishes, and has no identity.
//
// pkc-js finds the peers that have a community, and checks the community's
// signature and that of every post. It is large, so it loads only when someone
// adds an indexer or follows one, and it runs in a thread of its own.
import { BsoResolver } from '@bitsocial/bso-resolver';
import PKC from '@pkcprotocol/pkc-js';
import { ethereum } from '../src/lib/network.ts';
import type { Connections } from '../src/lib/network.ts';
import { isProfile, toProfile } from '../profiles/profile.ts';
import type { Profile } from '../profiles/profile.ts';
import { fitOf } from './fit.ts';
import type { Fit, Settings } from './fit.ts';
import { MAX_POST, POST, readPost } from './post.ts';

export type Posted = { cid: string; author: string; timestamp: number; content: string };
export type Community = { key: string; title: string; posts: Posted[]; complete: boolean; fit: Fit };
export type Standing = 'posted' | 'removed';

type Client = Awaited<ReturnType<typeof PKC>>;
// The part of a community and of a post that is used here. Each has its own types for the same events.
type Updating = { updatedAt?: number; update: () => Promise<unknown>; stop: () => Promise<unknown> };
type Listener = { on: (event: 'update' | 'error', listener: () => void) => unknown };
const LIMIT = 45_000;
const MAX_PAGES = 12;
// A node first answers with the copy it has. A newer one takes about a second.
const FRESH = 2500;
export const isKey = (v: string) => /^12D3KooW[1-9A-HJ-NP-Za-km-z]{44}$/.test(v);
export const isName = (v: string) => /^(?:[a-z0-9-]{1,63}\.)+bso$/.test(v);
const quiet = () => {};
function isList(content: string): boolean {
  try {
    return !!readPost(content);
  } catch {
    return false;
  }
}
const silent = Object.assign(quiet, { error: quiet, trace: quiet, child: (): unknown => silent }) as unknown as Parameters<BsoResolver['resolve']>[0]['log'];

export async function within<T>(work: Promise<T>, ms = LIMIT): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(Error('timeout')), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}
async function firstUpdate(resource: Updating, viaNode: boolean): Promise<void> {
  const events = resource as unknown as Listener;
  events.on('error', quiet);
  const updated = new Promise<void>((resolve) => {
    events.on('update', () => {
      if (resource.updatedAt) resolve();
    });
  });
  await within(Promise.all([resource.update(), updated]));
  if (viaNode) await new Promise((resolve) => setTimeout(resolve, FRESH));
}
const stop = (resource: Updating) => void resource.stop().catch(quiet);

// The names are kept on Ethereum. One provider could lie about them, so two must agree.
export async function keyOf(name: string): Promise<string> {
  const answers = new Map<string, number>();
  let left = ethereum.length;
  return new Promise((resolve, reject) => {
    for (const provider of ethereum) {
      const resolver = new BsoResolver({ key: provider, provider });
      within(resolver.resolve({ name, log: silent }), 12_000)
        .then((found) => {
          const key = found?.publicKey ?? '';
          answers.set(key, 1 + (answers.get(key) ?? 0));
          if (answers.get(key) === 2) {
            if (isKey(key)) resolve(key);
            else reject(Error('unknown'));
          }
        })
        .catch(quiet)
        .finally(() => {
          void resolver.destroy({ log: silent }).catch(quiet);
          if (!--left) reject(Error('name'));
        });
    }
  });
}

export class Network {
  private client: Promise<Client> | undefined;
  private readonly settings: Pick<Connections, 'node' | 'routers'>;
  constructor(settings: Pick<Connections, 'node' | 'routers'>) {
    this.settings = settings;
  }

  private open(): Promise<Client> {
    const { node, routers } = this.settings;
    this.client ??= PKC({
      ...(node
        ? { pkcRpcClientsOptions: [node], httpRoutersOptions: [] }
        : { libp2pJsClientsOptions: [{ key: 'reader' }], httpRoutersOptions: routers, kuboRpcClientsOptions: [], pubsubKuboRpcClientsOptions: [] }),
      ipfsGatewayUrls: [],
      nameResolvers: [],
      resolveAuthorNames: false,
      validatePages: true,
      noData: true,
    }).then((client) => {
      client.on('error', quiet);
      return client;
    });
    this.client.catch(() => {
      this.client = undefined;
    });
    return this.client;
  }

  private async load(address: string) {
    const typed = address.trim();
    const named = typed.toLowerCase();
    if (!isKey(typed) && !isName(named)) throw Error('address');
    const [client, key] = await Promise.all([within(this.open()), isKey(typed) ? typed : keyOf(named)]);
    const community = await client.createCommunity({ publicKey: key });
    try {
      await firstUpdate(community, !!this.settings.node);
      if (community.publicKey !== key) throw Error('integrity');
      return { key, community };
    } catch (error) {
      stop(community);
      throw error;
    }
  }
  async profile(address: string): Promise<Profile> {
    const { community } = await this.load(address);
    try {
      if (!isProfile(community)) throw Error('other');
      return toProfile(community);
    } finally {
      stop(community);
    }
  }
  // Every post here that announces a list. Newest first when the community keeps that order.
  async community(address: string): Promise<Community> {
    const { key, community } = await this.load(address);
    try {
      const { pages, pageCids, getPage } = community.posts;
      const fetchPage = (cid: string) => within(getPage.call(community.posts, { cid }));
      const newest = (pageCids as Record<string, string | undefined>).new;
      let page = newest ? await fetchPage(newest) : Object.values(pages)[0];
      const found: Posted[] = [];
      let seen = 0;
      let total = 0;
      for (; page && seen < MAX_PAGES; seen++) {
        for (const { cid, content, timestamp, author, removed, deleted } of page.comments) {
          if (removed || deleted) continue;
          total++;
          if (!content || content.length > MAX_POST || !content.includes(`"${POST}"`)) continue;
          found.push({ cid, author: author.publicKey, timestamp, content });
        }
        page = page.nextCid ? await fetchPage(page.nextCid) : undefined;
      }
      const fit = fitOf(community as Settings, total, found.filter((p) => isList(p.content)).length);
      return { key, title: String(community.title ?? '').slice(0, 100), posts: found, complete: !page, fit };
    } finally {
      stop(community);
    }
  }

  // Whether a post still stands. Its author can delete it, and the community can remove it.
  async standing(cid: string): Promise<Standing> {
    const comment = await (await within(this.open())).createComment({ cid });
    try {
      await firstUpdate(comment, !!this.settings.node);
      return comment.removed || comment.deleted ? 'removed' : 'posted';
    } finally {
      stop(comment);
    }
  }

  // A small text file on IPFS. pkc-js checks that it is the one this address names.
  async text(cid: string): Promise<string> {
    return (await within((await within(this.open())).fetchCid({ cid }))).content;
  }

  async close(): Promise<void> {
    const client = await this.client?.catch(() => undefined);
    this.client = undefined;
    if (client) await within(client.destroy(), 4000).catch(quiet);
  }
}
export const reading = ['community', 'profile', 'standing', 'text'] as const;
export type Reading = Pick<Network, (typeof reading)[number]>;
