// The lists a reader uses, in the reader's own order. The one that comes with
// the app is an entry like any other: it can be moved, turned off or removed.
//
// A list stays usable when its publisher or its community is offline. It goes
// away when the post that announced it is taken back, and a newer post by the
// same author, with the same name, replaces it.
import { packFor } from '../catalogue/covers.ts';
import { BUILT_IN, readManifest } from '../catalogue/format.ts';
import type { Manifest, Pack } from '../catalogue/format.ts';
import type { Listed } from '../catalogue/thread.ts';
import type { Message } from '../src/bridge.ts';
import { isFeedState } from './feed.ts';
import type { Feed } from './feed.ts';
import type { Fit } from './fit.ts';
import type { Asking, Community, Posted } from './network.ts';
import { agree, getManifest, getPack, getPart, isPlace, readPost, sha256 } from './post.ts';
import type { Post } from './post.ts';

const MAX_LISTS = 64;
const LOCAL = 'local:';

type Source = { community: string; title: string; author: string; cid: string; timestamp: number; content: string; edited?: number };
type Direct = { url: string; sha256: string };
// `local` is a list that the reader made from a file or a link. Its parts are only on this device.
// With `feed`, the app adds what is new in that RSS feed.
type Entry = { key: string; on: boolean; source?: Source; direct?: Direct; local?: true; feed?: Feed; manifest?: string; gone?: boolean };
type Included = { manifest: string; base: string };
export type Problem = '' | 'network' | 'integrity' | 'format' | 'gone';
// What the interface shows about a list that was found in a community. `cid` is the post that shares it.
type Found = { key: string; name: string; about: string; created: string; count: number; author: string; timestamp: number; known: boolean; cid: string };
// `messages` is how many people wrote about a file there; `topics` holds all forum posts & replies.
export type Offer = {
  key: string;
  title: string;
  description?: string;
  flairs?: string[];
  requireFlair?: boolean;
  notes?: string[];
  complete: boolean;
  fit: Fit;
  messages: number;
  topics?: Message[];
  lists: Found[];
};
export type Followed = {
  key: string;
  on: boolean;
  problem: Problem;
  checking: boolean;
  manifest?: Manifest;
  source?: Source & { post: Post };
  direct?: Direct;
  local?: true;
  feed?: Feed;
};

type Env = {
  // The manifest of the list that comes with the app, if there is one.
  builtIn?: Included;
  // Others that come with it. They stay off until the reader adds one.
  extras?: ReadonlyMap<string, Included>;
  network: () => Pick<Asking, 'community' | 'standing' | 'text'>;
  fetch?: typeof fetch;
  save: (saved: string) => void | Promise<void>;
  changed: () => void;
};
type Candidate = Posted & { post: Post; key: string };

export const keyOf = (author: string, name: string): string => author + '/' + name;
// When its author last said what is in it.
const lastSaid = ({ timestamp, edited }: Pick<Posted, 'timestamp' | 'edited'>): number => Math.max(timestamp, edited ?? 0);
// The newest post for each author and name. Anything that is not a list is left out.
export function newest(posts: readonly Posted[], now = Date.now() / 1000): Candidate[] {
  const lists = new Map<string, Candidate>();
  for (const posted of posts) {
    try {
      const post = readPost(posted.content);
      const key = keyOf(posted.author, post.name);
      const last = lists.get(key);
      const at = lastSaid(posted);
      if (at > now + 300 || (last && (lastSaid(last) > at || (lastSaid(last) === at && last.cid > posted.cid)))) continue;
      lists.set(key, { ...posted, post, key });
    } catch {}
  }
  return [...lists.values()].sort((a, b) => b.timestamp - a.timestamp);
}

export class Following {
  private entries: Entry[] = [];
  private readonly problems = new Map<string, Problem>();
  private readonly checking = new Set<string>();
  private readonly manifests = new Map<string, Manifest>();
  // What the last look into a community found. Only these can be added.
  private readonly offered = new Map<string, { candidate: Candidate; community: Community }>();
  private readonly env: Env;
  constructor(env: Env) {
    this.env = env;
  }

  load(saved?: string): void {
    const first: Entry[] = this.env.builtIn ? [{ key: BUILT_IN, on: true }] : [];
    if (!saved) {
      this.entries = first;
      return;
    }
    try {
      const entries = (JSON.parse(saved) as Entry[]).map(({ feed, ...entry }): Entry => ({ ...entry, ...(isFeedState(feed) && { feed }) }));
      this.entries = entries.filter((e) => {
        if (this.included(e.key)) return true;
        if (e.local) return e.key.startsWith(LOCAL) && !!e.manifest && !!readManifest(e.manifest);
        if (e.direct && isPlace(e.direct.url) && e.direct.url.startsWith('https:') && e.key === 'direct:' + e.direct.url) return true;
        return !!e.source && keyOf(e.source.author, readPost(e.source.content).name) === e.key;
      });
    } catch {
      this.entries = first;
    }
  }
  // What is saved.
  get text(): string {
    return JSON.stringify(this.entries);
  }
  // Whether the lists were saved too. Most changes don't wait for that.
  private async commit(): Promise<boolean> {
    const saving = (async () => this.env.save(this.text))();
    this.env.changed();
    return saving.then(
      () => true,
      () => false,
    );
  }
  private entry(key: unknown): Entry | undefined {
    return this.entries.find((e) => e.key === key);
  }

  view(): Followed[] {
    return this.entries.map(({ key, on, source, direct, local, feed, manifest, gone }) => ({
      key,
      on,
      problem: gone ? 'gone' : (this.problems.get(key) ?? ''),
      checking: this.checking.has(key),
      ...(manifest && { manifest: this.read(manifest) }),
      ...(this.included(key) && { manifest: this.read(this.included(key)!.manifest) }),
      ...(source && { source: { ...source, post: readPost(source.content) } }),
      ...(direct && { direct }),
      ...(local && { local }),
      ...(feed && { feed }),
    }));
  }
  // What the search thread should hold now.
  lists(): Listed[] {
    return this.entries.flatMap(({ key, on, manifest, gone }): Listed[] => {
      const included = this.included(key);
      if (included) return [{ key, on, ...included }];
      return manifest && !gone ? [{ key, on, manifest }] : [];
    });
  }
  // The communities that the lists come from.
  communities(): { key: string; title: string }[] {
    return this.entries.flatMap(({ source }) => (source ? [{ key: source.community, title: source.title }] : []));
  }
  // A list that comes with the app, whether or not the reader uses it.
  private included(key: string): Included | undefined {
    return key === BUILT_IN ? this.env.builtIn : this.env.extras?.get(key);
  }
  // The ones that the reader doesn't have, to offer them.
  suggestions(): { key: string; manifest: Manifest }[] {
    const keys = [BUILT_IN, ...(this.env.extras?.keys() ?? [])];
    return keys.flatMap((key) => {
      const included = this.included(key);
      return included && !this.entry(key) ? [{ key, manifest: this.read(included.manifest) }] : [];
    });
  }
  // Raw verified manifest text for a followed list, if already loaded.
  manifestOf(key: string): string | undefined {
    return this.included(key)?.manifest ?? this.entry(key)?.manifest;
  }
  sourceOfEntry(key: string): { community: string; title: string; author: string; cid: string; timestamp: number; post: Post } | undefined {
    const source = this.entry(key)?.source;
    return source ? { ...source, post: readPost(source.content) } : undefined;
  }
  baseOf(key: string): string | undefined {
    return this.included(key)?.base;
  }
  // The caller has kept its parts, but only this entry leads to them, so this waits until it is saved.
  // With `instead`, it takes the place of an older version of itself. What a feed brings doesn't turn one on again.
  async addLocal(manifest: string, digest: string, instead?: string, feed?: Feed): Promise<{ ok: true; key: string } | { ok: false; reason: 'full' | 'gone' | 'disk' }> {
    readManifest(manifest);
    const key = LOCAL + digest.slice(0, 32);
    const known = this.entry(key) ?? this.entry(instead ?? '');
    if (instead !== undefined && !known?.local) return { ok: false, reason: 'gone' };
    if (!known && this.entries.length >= MAX_LISTS) return { ok: false, reason: 'full' };
    const entry: Entry = known ?? { key, on: true };
    const before = { ...entry };
    Object.assign(entry, { key, on: !(feed && instead) || entry.on, local: true, manifest, ...(feed && { feed }) });
    if (!known) this.entries.push(entry);
    if (await this.commit()) {
      if (before.key !== key) this.problems.delete(before.key);
      return { ok: true, key };
    }
    // Another tab may have saved meanwhile, and then these are no longer the same objects.
    if (known) Object.assign(this.entry(key) ?? entry, before);
    else this.entries = this.entries.filter((e) => e.key !== key);
    this.env.changed();
    return { ok: false, reason: 'disk' };
  }
  // The app has read the feed, and nothing in it was new.
  noteFeed(feed: Feed): void {
    const entry = this.entries.find((e) => e.feed?.url === feed.url);
    if (!entry) return;
    entry.feed = feed;
    void this.commit();
  }
  // Every part that a list here needs, also one that is off or that its community removed.
  parts(): Set<string> {
    return new Set(this.view().flatMap(({ manifest }) => manifest?.parts.map((part) => part.sha256) ?? []));
  }
  localManifest(key: string): Manifest | undefined {
    const entry = this.entry(key);
    return entry?.local && entry.manifest ? readManifest(entry.manifest) : undefined;
  }
  // Follow a direct HTTPS catalogue or shard folder (verified by SHA-256).
  addDirect(url: string, manifestText: string, digest: string): string | undefined {
    const clean = url.endsWith('/') ? url : url + '/';
    const key = 'direct:' + clean;
    if (this.entry(key)) {
      this.turn(key, true);
      return key;
    }
    if (!isPlace(clean) || !clean.startsWith('https:') || this.entries.length >= MAX_LISTS) return undefined;
    readManifest(manifestText);
    this.entries.push({ key, on: true, direct: { url: clean, sha256: digest }, manifest: manifestText });
    void this.commit();
    return key;
  }
  hasDirect(url: string): boolean {
    const clean = url.endsWith('/') ? url : url + '/';
    return !!this.entry('direct:' + clean);
  }
  // `keys` are the lists that this added.
  async followCommunity(address: string, limit = 8): Promise<{ added: number; keys: string[]; followed: number; total: number; community: string; title: string }> {
    const offer = await this.look(address);
    const keys: string[] = [];
    let rebound = false;
    for (const item of offer.lists.slice(0, limit)) {
      const existing = this.entry(item.key);
      if (!existing) {
        if (this.add(item.key)) keys.push(item.key);
      } else if (existing.source && existing.source.community !== offer.key) {
        const offered = this.offered.get(item.key);
        if (offered) {
          const nextSource = this.sourceOf(offered.candidate, offered.community);
          const samePost = existing.source.cid === nextSource.cid && existing.source.content === nextSource.content;
          existing.source = nextSource;
          rebound = true;
          if (!samePost) void this.prepare(item.key, nextSource);
        }
      }
    }
    if (rebound) void this.commit();
    const followed = offer.lists.filter((item) => {
      const entry = this.entry(item.key);
      return !!entry?.on && entry.source?.community === offer.key;
    }).length;
    return { added: keys.length, keys, followed, total: offer.lists.length, community: offer.key, title: offer.title };
  }
  async coverPackBytes(key: string, pack: Pack): Promise<Uint8Array<ArrayBuffer>> {
    const post = this.entry(key)?.source?.content;
    if (!post) throw Error('network');
    return getPack(readPost(post), pack, undefined, this.env.fetch);
  }

  async look(address: string): Promise<Offer> {
    const community = await this.env.network().community(address);
    const candidates = newest(community.posts);
    for (const candidate of candidates) this.offered.set(candidate.key, { candidate, community });
    return {
      key: community.key,
      title: community.title,
      description: community.description ?? '',
      flairs: community.flairs ?? [],
      requireFlair: community.requireFlair ?? false,
      notes: [...(community.fit.kind === 'other' ? [community.fit.why] : []), ...community.writing],
      complete: community.complete,
      fit: community.fit,
      messages: community.messages.length,
      topics: community.topics ?? community.messages,
      lists: candidates.map(({ key, cid, author, timestamp, post: { name, about, created, count } }) => ({
        key,
        name,
        about,
        created,
        count,
        author,
        timestamp,
        known: !!this.entry(key),
        cid,
      })),
    };
  }

  add(key: string): boolean {
    // It is there already, for example after a second click.
    if (this.entry(key)) return true;
    if (this.entries.length >= MAX_LISTS) return false;
    if (this.included(key)) {
      this.entries.push({ key, on: true });
      void this.commit();
      return true;
    }
    const offer = this.offered.get(key);
    if (!offer) return false;
    this.entries.push({ key, on: true, source: this.sourceOf(offer.candidate, offer.community) });
    void this.commit();
    void this.prepare(key);
    return true;
  }
  private sourceOf({ author, cid, timestamp, content, edited }: Candidate, { key, title }: Community): Source {
    return { community: key, title, author, cid, timestamp, content, ...(edited && { edited }) };
  }
  // Fetch the list that a new post names. Until it is here and checked, the previous one stays.
  private async prepare(key: string, source = this.entry(key)?.source): Promise<void> {
    if (!source || this.checking.has(key)) return;
    this.checking.add(key);
    this.env.changed();
    try {
      const post = readPost(source.content);
      const manifest = await getManifest(post, { text: (cid) => this.env.network().text(cid), fetch: this.env.fetch });
      agree(post, manifest);
      const entry = this.entry(key);
      if (entry) Object.assign(entry, { source, manifest, gone: undefined });
      this.problems.delete(key);
    } catch (error) {
      this.fail(key, error);
    } finally {
      this.checking.delete(key);
      void this.commit();
    }
  }
  fail(key: string, error: unknown): void {
    const reason = error instanceof Error ? error.message : '';
    this.problems.set(key, reason === 'integrity' || reason === 'format' ? reason : 'network');
    this.env.changed();
  }

  fine(key: string): void {
    this.problems.delete(key);
  }

  turn(key: string, on: boolean): boolean {
    const entry = this.entry(key);
    if (!entry || entry.on === on) return false;
    entry.on = on;
    void this.commit();
    return true;
  }
  has(key: string): boolean {
    return !!this.entry(key);
  }
  // Whether it can be added without looking into its community again.
  isOffered(key: string): boolean {
    return this.offered.has(key);
  }
  drop(key: string): boolean {
    const before = this.entries.length;
    this.entries = this.entries.filter((e) => e.key !== key);
    this.problems.delete(key);
    if (this.entries.length === before) return false;
    void this.commit();
    return true;
  }
  dropCommunity(communityKey: string): number {
    const dropped = this.entries.filter((e) => e.source?.community === communityKey);
    if (!dropped.length) return 0;
    this.entries = this.entries.filter((e) => e.source?.community !== communityKey);
    for (const entry of dropped) this.problems.delete(entry.key);
    void this.commit();
    return dropped.length;
  }
  move(key: string, to: number): boolean {
    const from = this.entries.findIndex((e) => e.key === key);
    if (from < 0 || !Number.isSafeInteger(to) || to < 0 || to >= this.entries.length || to === from) return false;
    const [entry] = this.entries.splice(from, 1);
    this.entries.splice(to, 0, entry);
    void this.commit();
    return true;
  }

  // Look for newer posts, and for posts that were taken back.
  async check(): Promise<void> {
    const followed = this.entries.filter((e) => e.source && !this.checking.has(e.key));
    const communities = new Set(followed.map((e) => e.source?.community ?? ''));
    await Promise.all(
      [...communities].map(async (address) => {
        const here = followed.filter((e) => e.source?.community === address);
        const community = await this.env
          .network()
          .community(address)
          .catch(() => undefined);
        const posts = new Map(newest(community?.posts ?? []).map((c) => [c.key, c]));
        for (const { key, source, manifest, gone } of here) {
          const now = posts.get(key);
          const isOther = now && source && (now.cid !== source.cid || now.content !== source.content);
          // A node can answer with an older copy, from before the last change.
          if (community && isOther && lastSaid(now) >= lastSaid(source)) await this.prepare(key, this.sourceOf(now, community));
          else if (now || !source) {
            if (!manifest || gone || this.problems.has(key)) await this.prepare(key);
          } else {
            // Not in the pages that were read. Ask about the post itself before believing it.
            const standing =
              community &&
              (await this.env
                .network()
                .standing(source.cid)
                .catch(() => undefined));
            const entry = this.entry(key);
            if (entry && standing === 'removed' && !entry.gone) {
              entry.gone = true;
              void this.commit();
            } else if (!manifest) await this.prepare(key);
          }
        }
      }),
    );
  }

  async part(key: string, index: number): Promise<Uint8Array<ArrayBuffer>> {
    const entry = this.entry(key);
    if (!entry?.manifest) throw Error('format');
    const manifest = readManifest(entry.manifest);
    if (entry.direct) {
      const part = manifest.parts.at(index);
      if (!part) throw Error('format');
      const fetcher = this.env.fetch ?? globalThis.fetch.bind(globalThis);
      const reply = await fetcher(`${entry.direct.url}${part.sha256}.part`, {
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(60_000),
      });
      if (!reply.ok) throw Error('network');
      const data = new Uint8Array(await reply.arrayBuffer());
      if (data.length !== part.bytes || (await sha256(data)) !== part.sha256) throw Error('integrity');
      return data;
    }
    // Nobody else has a list that was made here.
    if (!entry.source) throw Error(entry.local ? 'network' : 'format');
    return getPart(readPost(entry.source.content), manifest, index, { text: (cid) => this.env.network().text(cid), fetch: this.env.fetch });
  }

  // The pack of covers that has the book in row `n`, and a way to get it.
  pack(key: string, n: number): { pack: Pack; base?: string; get: () => Promise<Uint8Array<ArrayBuffer>> } | undefined {
    const list = this.lists().find((l) => l.key === key);
    const pack = list && packFor(this.read(list.manifest).covers, n);
    if (!pack) return undefined;
    const entry = this.entry(key);
    if (entry?.direct) {
      const url = `${entry.direct.url}${pack.sha256}.covers`;
      return {
        pack,
        base: list.base,
        get: async () => {
          const fetcher = this.env.fetch ?? globalThis.fetch.bind(globalThis);
          const reply = await fetcher(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(60_000) });
          if (!reply.ok) throw Error('network');
          const data = new Uint8Array(await reply.arrayBuffer());
          if (data.length !== pack.bytes || (await sha256(data)) !== pack.sha256) throw Error('integrity');
          return data;
        },
      };
    }
    const post = entry?.source?.content;
    return { pack, base: list.base, get: () => (post ? getPack(readPost(post), pack, undefined, this.env.fetch) : Promise.reject(Error('network'))) };
  }
  // Manifests are read for every change on the screen, so each is only parsed once.
  private read(text: string): Manifest {
    const known = this.manifests.get(text) ?? readManifest(text);
    this.manifests.set(text, known);
    return known;
  }
}
