// Runs the reader's own profile, and keeps copies of the profiles they follow.
//
// A profile has two keys. Its address is the owner's key, which also signs what
// they write. A second key, which stays in the node, signs the latest version of
// the profile every few minutes. One record, signed by the owner, connects them.
//
// Each version comes with a date after which nobody accepts it. pkc-js picks 48
// hours, so a profile would vanish two days after its owner's computer went to
// sleep, even with copies around. This signs the same version again for a year.
import PKC, { createAnchorIpnsRecord } from '@pkcprotocol/pkc-js';
import { isKey, isName, keyOf, within } from '../indexers/network.ts';
import type { About } from '../src/bridge.ts';
import { isProfile, KIND, toProfile } from './profile.ts';
import type { Community, Profile } from './profile.ts';

// What it takes to pass on somebody else's profile: the signed records, by name, and the files they lead to.
export type Kept = { records: Record<string, string>; files: string[] };
export type Told = { event: 'own'; profile: Profile } | { event: 'followed'; profile: Profile; kept: Kept };
export type Setup = {
  // The IPFS program on this computer.
  api: string;
  data: string;
  // The reader's own server, if the profile runs there instead.
  server: string;
};

const VALID = '8760h';
const MAX_PAGES = 10;
const HOUR = 3_600_000;
type Client = Awaited<ReturnType<typeof PKC>>;
type Signer = Awaited<ReturnType<Client['createSigner']>>;
type Listener = { on: (event: 'update' | 'error', listener: () => void) => unknown };
type Followed = Community &
  Listener & {
    updateCid?: string;
    ipnsHops?: string[];
    posts: Community['posts'] & { pageCids: Record<string, string | undefined>; getPage: (page: { cid: string }) => Promise<{ nextCid?: string }> };
    update: () => Promise<unknown>;
    stop: () => Promise<unknown>;
  };
type Own = Followed & {
  signer: { address: string; ipnsKeyName?: string };
  anchorRecordSequence?: unknown;
  edit: (changes: object) => Promise<unknown>;
  start: () => Promise<unknown>;
  delete: () => Promise<unknown>;
  publishAnchorRecord: (record: Uint8Array) => Promise<unknown>;
};
type Copy = { community: Followed; files: string[]; busy?: Promise<void>; announced?: boolean };
type Verdict = { challengeSuccess: boolean; reason?: string };
type Sent = {
  publish: () => Promise<unknown>;
  stop: () => Promise<unknown>;
  once: (event: 'challengeverification', listener: (verdict: Verdict) => void) => unknown;
} & Listener;
const quiet = () => {};
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const settings = (key: string) => ({
  roles: { [key]: { role: 'owner' as const } },
  suggested: { uiType: KIND },
  settings: {
    // Nobody but the owner can publish here, so the node listens to nobody.
    disablePubsubChallengeExchange: true,
    challenges: [{ name: 'fail', options: { error: 'Only the owner can post to this profile.' }, publicOptions: ['error'], exclude: [{ roles: ['owner'] }] }],
    pages: { posts: [{ name: 'new', preloaded: true }], replies: [] },
  },
});

export class Host {
  private readonly setup: Setup;
  private readonly tell: (told: Told) => void;
  private here: Promise<Client> | undefined;
  private there: Promise<Client> | undefined;
  private own: { community: Own; signer: Signer; longer?: ReturnType<typeof setTimeout> } | undefined;
  private readonly following = new Map<string, Copy>();

  private readonly again: ReturnType<typeof setInterval>;
  constructor(setup: Setup, tell: (told: Told) => void) {
    this.setup = setup;
    this.tell = tell;
    this.again = setInterval(() => void this.announce().catch(quiet), HOUR);
  }

  private async open(options: object): Promise<Client> {
    const client = await PKC({ ipfsGatewayUrls: [], nameResolvers: [], resolveAuthorNames: false, validatePages: true, ...options });
    client.on('error', quiet);
    return client;
  }
  private local(): Promise<Client> {
    const { api, data } = this.setup;
    // The routers are set in that program already. Named here, pkc-js would replace its settings.
    return (this.here ??= this.open({ dataPath: data, kuboRpcClientsOptions: [api], pubsubKuboRpcClientsOptions: [api], httpRoutersOptions: [] }));
  }
  // The node that has the profile.
  private node(): Promise<Client> {
    const { server } = this.setup;
    return server ? (this.there ??= this.open({ pkcRpcClientsOptions: [server], httpRoutersOptions: [], noData: true })) : this.local();
  }
  private async kubo<T>(path: string, values: Record<string, string>, body?: Uint8Array<ArrayBuffer>): Promise<T[]> {
    const form = body && new FormData();
    form?.append('file', new Blob([body as Uint8Array<ArrayBuffer>]));
    const response = await fetch(`${this.setup.api}/${path}?${new URLSearchParams(values).toString()}`, {
      method: 'POST',
      signal: AbortSignal.timeout(30_000),
      ...(form && { body: form }),
    });
    const answer = await response.text();
    if (!response.ok) throw Error('ipfs');
    return answer
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as T);
  }

  // The reader's own profile.
  async create({ name, about }: About, privateKey: string): Promise<Profile> {
    const client = await this.node();
    const signer = await client.createSigner({ type: 'ed25519', privateKey });
    const key = signer.address;
    const community = (await client.createCommunity({ anchor: { publicKey: key }, title: name, description: about, ...settings(key) })) as unknown as Own;
    // The highest number counts. With the time as the number, the newest node wins, also when a saved key is used on another Mac.
    const sequence = Math.floor(Date.now() / 1000);
    await community.publishAnchorRecord(await createAnchorIpnsRecord({ anchorSigner: signer, minterIpnsName: community.signer.address, sequence }));
    return this.run(community, signer);
  }
  async resume(privateKey: string): Promise<Profile> {
    const client = await this.node();
    const signer = await client.createSigner({ type: 'ed25519', privateKey });
    const community = (await client.createCommunity({ publicKey: signer.address })) as unknown as Own;
    if (!('start' in community)) throw Error('missing');
    return this.run(community, signer);
  }
  private async run(community: Own, signer: Signer): Promise<Profile> {
    this.own = { community, signer };
    community.on('error', quiet);
    community.on('update', () => this.changed());
    await community.start();
    for (let i = 0; i < 300 && !community.updatedAt; i++) await pause(100);
    if (!community.updatedAt) throw Error('timeout');
    this.changed();
    return toProfile(community);
  }
  private changed(): void {
    const { own } = this;
    if (!own?.community.updatedAt) return;
    this.tell({ event: 'own', profile: toProfile(own.community) });
    // A server is always on, and signs a new version long before the last one ends.
    if (this.setup.server) return;
    clearTimeout(own.longer);
    own.longer = setTimeout(() => void this.lengthen().catch(quiet), 1500);
  }
  // Should pkc-js publish another version meanwhile, its own update brings this back with that one.
  private async lengthen(): Promise<void> {
    const { updateCid, signer } = this.own?.community ?? {};
    if (!updateCid || !signer?.ipnsKeyName) return;
    await this.kubo('name/publish', { arg: '/ipfs/' + updateCid, key: signer.ipnsKeyName, lifetime: VALID, ttl: '1m', resolve: 'false', 'allow-offline': 'true' });
  }

  private async send(sent: Sent): Promise<void> {
    sent.on('error', quiet);
    try {
      const verdict = await within(
        new Promise<Verdict>((resolve, reject) => {
          sent.once('challengeverification', resolve);
          sent.publish().catch(reject);
        }),
      );
      if (!verdict.challengeSuccess) throw Error('refused');
    } finally {
      await sent.stop().catch(quiet);
    }
  }
  private mine() {
    if (!this.own) throw Error('missing');
    return this.own;
  }
  // The change is part of the profile once a new version is out.
  private async settled(done: (profile: Profile) => boolean): Promise<Profile> {
    const { community } = this.mine();
    for (let i = 0; i < 300; i++) {
      const profile = toProfile(community);
      if (done(profile)) return profile;
      await pause(100);
    }
    throw Error('timeout');
  }
  async edit({ name, about }: About): Promise<Profile> {
    await this.mine().community.edit({ title: name, description: about });
    return this.settled((p) => p.name === name && p.about === about);
  }
  async post(content: string): Promise<Profile> {
    const { signer } = this.mine();
    const comment = await (await this.node()).createComment({ signer, communityPublicKey: signer.address, content });
    await this.send(comment as unknown as Sent);
    return this.settled((p) => p.notes.some((n) => n.cid === comment.cid));
  }
  async erase(cid: string): Promise<Profile> {
    const { signer } = this.mine();
    const edit = await (await this.node()).createCommentEdit({ signer, communityPublicKey: signer.address, commentCid: cid, deleted: true });
    await this.send(edit as unknown as Sent);
    return this.settled((p) => !p.notes.some((n) => n.cid === cid));
  }
  // The last version stays valid for a year, so it has to be an empty one.
  async remove(): Promise<void> {
    const { community, longer } = this.mine();
    for (const { cid } of toProfile(community).notes) await this.erase(cid);
    await this.edit({ name: 'Deleted profile', about: '' });
    clearTimeout(longer);
    if (!this.setup.server) await this.lengthen();
    // Time to pass it on to whoever is listening.
    await pause(5000);
    this.own = undefined;
    await community.delete();
  }

  // Other people's profiles.
  async follow(key: string, kept?: Kept): Promise<void> {
    if (this.following.has(key)) return;
    // After a restart, the IPFS program has the files but no longer answers for the records.
    for (const [name, record] of Object.entries(kept?.records ?? {})) await this.put(name, record).catch(quiet);
    const community = (await (await this.local()).createCommunity({ publicKey: key })) as unknown as Followed;
    const one: Copy = { community, files: kept?.files ?? [] };
    this.following.set(key, one);
    community.on('error', quiet);
    community.on('update', () => {
      // One at a time. The last one always runs.
      one.busy = (one.busy ?? Promise.resolve()).then(() => this.keep(key)).catch(quiet);
    });
    void community.update().catch(quiet);
  }
  async unfollow(key: string): Promise<void> {
    const one = this.following.get(key);
    this.following.delete(key);
    await one?.community.stop().catch(quiet);
    for (const file of one?.files ?? []) await this.kubo('pin/rm', { arg: file }).catch(quiet);
  }
  private put = (name: string, record: string) =>
    this.kubo('routing/put', { arg: '/ipns/' + name, 'allow-offline': 'true' }, new Uint8Array(Buffer.from(record, 'base64')));
  private async record(name: string): Promise<string> {
    const found = (await this.kubo<{ Extra?: string }>('routing/get', { arg: '/ipns/' + name })).find((e) => e.Extra);
    if (!found?.Extra) throw Error('missing');
    return found.Extra;
  }
  private async keep(key: string): Promise<void> {
    const one = this.following.get(key);
    if (!one?.community.updatedAt || !one.community.updateCid || !isProfile(one.community)) return;
    const { community } = one;
    const { posts, updateCid: version = '', ipnsHops = [key] } = community;
    const files = [version];
    for (let cid = posts.pageCids.new; cid && files.length <= MAX_PAGES; cid = (await within(posts.getPage({ cid }))).nextCid) files.push(cid);
    for (const arg of files) if (!one.files.includes(arg)) await this.kubo('pin/add', { arg });
    const records = Object.fromEntries(await Promise.all(ipnsHops.map(async (name) => [name, await this.record(name)] as const)));
    if (!this.following.has(key)) return;
    const before = one.files;
    one.files = files;
    this.tell({ event: 'followed', profile: toProfile(community), kept: { records, files } });
    if (!one.announced) await this.announce().catch(quiet);
    one.announced = true;
    for (const arg of before) if (!files.includes(arg)) await this.kubo('pin/rm', { arg }).catch(quiet);
  }
  // Readers ask the routers who has a profile. Its owner's node says so, and the ones that keep a copy
  // have to say it too, or nobody finds them while the owner is away.
  async announce(): Promise<void> {
    if (!this.following.size) return;
    const [{ Strings: topics }] = await this.kubo<{ Strings: string[] | null }>('pubsub/ls', {});
    for (const topic of topics ?? []) {
      // The first letter says how the rest is written.
      const name = topic.startsWith('u') ? Buffer.from(topic.slice(1), 'base64url').toString() : topic;
      if (!name.startsWith('/record/')) continue;
      const [{ Key }] = await this.kubo<{ Key: string }>('block/put', { 'cid-codec': 'raw', pin: 'true' }, new TextEncoder().encode('floodsub:' + name));
      await this.kubo('routing/provide', { arg: Key }).catch(quiet);
    }
  }
  // Has a look at a profile without keeping it.
  async look(address: string): Promise<Profile> {
    const typed = address.trim();
    if (!isKey(typed) && !isName(typed.toLowerCase())) throw Error('address');
    const key = isKey(typed) ? typed : await keyOf(typed.toLowerCase());
    const known = this.following.get(key)?.community;
    if (known?.updatedAt) return toProfile(known);
    const community = (await (await this.local()).createCommunity({ publicKey: key })) as unknown as Followed;
    community.on('error', quiet);
    try {
      void community.update().catch(quiet);
      for (let i = 0; i < 450 && !community.updatedAt; i++) await pause(100);
      if (!community.updatedAt) throw Error('timeout');
      if (!isProfile(community)) throw Error('other');
      return toProfile(community);
    } finally {
      void community.stop().catch(quiet);
    }
  }

  async close(): Promise<void> {
    const { own } = this;
    clearInterval(this.again);
    clearTimeout(own?.longer);
    if (own && !this.setup.server) {
      // The last word, which has to last.
      await own.community.stop().catch(quiet);
      await this.lengthen().catch(quiet);
    }
    await Promise.all([this.here, this.there].map(async (client) => within((await client)?.destroy() ?? Promise.resolve(), 8000).catch(quiet)));
  }
}
export const hosting = ['create', 'resume', 'edit', 'post', 'erase', 'remove', 'follow', 'unfollow', 'look'] as const;
export type Hosting = Pick<Host, (typeof hosting)[number]>;
