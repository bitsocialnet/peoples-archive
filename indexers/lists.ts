// The reader's lists, together with the thread that searches them and the one
// that reads Bitsocial. Both apps hold one of these. They differ in where things
// are kept, and in how a thread is started.
import { decodePack } from '../catalogue/covers.ts';
import { BUILT_IN, MAX_MANIFEST, SCHEMA_V4, decodePart, readManifest, validBook } from '../catalogue/format.ts';
import type { Book, Pack, Part } from '../catalogue/format.ts';
import type { Question } from '../catalogue/shelves.ts';
import { facetNames } from '../catalogue/store.ts';
import type { FacetName } from '../catalogue/store.ts';
import { Questions } from '../catalogue/thread.ts';
import type { FromSearch, Searching, ToSearch } from '../catalogue/thread.ts';
import type {
  CatalogueInfo,
  Facets,
  Indexing,
  ListInfo,
  ListStatus,
  Looked,
  Message,
  NewSource,
  PublicBook,
  RoomInfo,
  Said,
  Seen,
  SharedSource,
  Suggestion,
} from '../src/bridge.ts';
import { defaults, readConnections } from '../src/lib/network.ts';
import type { Connections } from '../src/lib/network.ts';
import { toPublicBook } from '../src/lib/public-book.ts';
import type { Answered } from '../profiles/away.ts';
import type { Writer } from '../talk/key.ts';
import { Talk } from '../talk/talk.ts';
import type { CriteriaDocument, VoteEntry } from '../directories/voting.ts';
import { isKey, isName } from './address.ts';
import { Following, keyOf, newest } from './following.ts';
import type { Asking } from './network.ts';
import { News } from './news.ts';
import { isPlace, readUpTo, sha256 } from './post.ts';
import { buildList, composePost, mirrorFiles, pinListToIpfs, rebuildFromParts, unpackPart } from './publish.ts';
import type { BuiltList } from './publish.ts';
import { isFeed, readItems } from './feed.ts';
import type { AskAround, Feed } from './feed.ts';
import { openLink } from './source.ts';
import type { Opened } from './source.ts';
import { Shared } from './shared.ts';

// One Bitsocial thread, for as long as the connections stay the same.
export type NetworkThread = { ask: Questions<Asking>['ask']; close: () => void };
type Bytes = Uint8Array<ArrayBuffer>;
// What is saved, each under a name of its own.
export type Kept = 'lists' | 'connections' | 'talk' | 'news';
export type Env = {
  builtIn?: { manifest: string; base: string };
  // Lists that come with the app and wait until the reader adds them.
  extras?: ReadonlyMap<string, { manifest: string; base: string }>;
  search: (message: ToSearch) => void;
  openNetwork: (settings: Connections) => NetworkThread;
  // Other defaults, for a mirror that names its own.
  standard?: Connections;
  save: (name: Kept, text: string) => void | Promise<void>;
  // Who writes here, if somebody does.
  me: () => Writer | undefined;
  changed: () => void;
  // Parts and covers of lists, kept between visits so mirrors and takeovers work offline.
  kept?: { get: (sha256: string) => Promise<Bytes | undefined>; put: (sha256: string, data: Bytes) => Promise<void>; drop?: (sha256: string) => Promise<void> };
  // A file that comes with the app.
  read: (base: string, pack: Pack) => Promise<Bytes>;
  // Read a part of the built-in catalogue, for mirroring or continuing it.
  readPart?: (base: string, part: Part) => Promise<Bytes>;
  // Optional IPFS pinning hook (Mac app's Kubo node) for publishing large lists without a web server.
  pinIpfs?: (text: string) => Promise<string>;
  // For magnet links, and for feeds of them.
  askAround?: AskAround;
  // Optional isolated fetch (used by Electron main process for HTTPS shard/collection fetches).
  fetch?: typeof fetch;
};

export type MirrorBundle = { name: string; count: number; files: { path: string; data: Bytes }[]; missingParts: number };
export type ContinueRequest = { key: string; community: string; name?: string; about?: string; at?: string[]; pinIpfs?: boolean };
// With `into`, the books go into a collection that the reader made before. With `feed`, the app adds what is new in it later.
export type AddBooksRequest = { name: string; about: string; books: Book[]; into?: string; feed?: Feed };
export type Added = { ok: true; key: string } | { ok: false; reason: 'empty' | 'full' | 'gone' | 'disk' | 'network' | 'integrity' };
export type ReportListingRequest = { listKey: string; bookId: string; title: string; reason: string; details: string };
const ARCHIVE = 'Internet Archive';
const OPEN_PACKS = 12;
// The most books that people wrote about to look up.
const MAX_TALKED = 500;
type Loaded = { ready: number; kinds: number[]; complete: boolean; rest?: number };
const reasons = ['address', 'name', 'unknown', 'timeout'] as const;
const messageOf = (error: unknown) => (error instanceof Error ? error.message : '');
// Close the Bitsocial connection when nothing has used it for a while.
const IDLE = 60_000;
// An app that stays open looks for new versions this often.
const AGAIN = 3 * 60 * 60_000;

// Saving a copy of a list as files is up to each app. This only makes them, with `mirror`.
// A magnet link can name many trackers.
const MAX_LINK = 8000;
// What Discover reads at a time, and how long that is good for.
const MAX_LOOKS = 24;
const RECENT = 5 * 60_000;
// A feed can hold many torrents, and asking around for one takes a while.
const MAX_FEED = 16 * 1024 * 1024;
// After each round the app saves what it has, so that closing it loses little. Asking for one torrent takes up to 90 seconds.
const ROUND = 2 * 60_000;
export class Lists implements Omit<Indexing, 'mirrorList'> {
  readonly questions: Questions<Searching>;
  readonly following: Following;
  readonly talk: Talk;
  readonly news: News;
  private readonly shared = new Shared();
  // When the app last read a community, and whether it answered.
  private readonly looks = new Map<string, { at: number; answered: boolean }>();
  connected: Connections;
  private readonly env: Env;
  private readonly loaded = new Map<string, Loaded>();
  private readonly broken = new Set<string>();
  private readonly packs = new Map<string, Promise<(Bytes | undefined)[]>>();
  private network: { thread: NetworkThread; uses: number; timer?: ReturnType<typeof setTimeout> } | undefined;
  private adding: Promise<unknown> = Promise.resolve();
  // The feeds that are being read now.
  private readonly reading = new Set<string>();
  private closed = false;
  private sent = '';
  private talked: PublicBook[] = [];
  private looked = '';
  private checks: ReturnType<typeof setInterval> | undefined;

  constructor(env: Env) {
    this.env = env;
    this.connected = env.standard ?? defaults;
    this.questions = new Questions((question) => env.search(question));
    this.following = new Following({
      builtIn: env.builtIn,
      extras: env.extras,
      network: () => ({
        community: async (address) => {
          const community = await this.use((network) => network.community(address));
          this.talk.hear(community);
          return community;
        },
        standing: (cid) => this.use((network) => network.standing(cid)),
        text: (cid) => this.use((network) => network.text(cid)),
      }),
      fetch: env.fetch,
      save: (text) => env.save('lists', text),
      changed: () => {
        this.arrange();
        this.news.follow();
        env.changed();
      },
    });
    this.talk = new Talk({
      listed: () => this.following.communities(),
      me: env.me,
      use: (work) => this.use(work),
      save: (text) => env.save('talk', text),
      changed: () => {
        void this.findTalked();
        this.news.follow();
        env.changed();
      },
    });
    this.news = new News({
      followed: () => new Set(this.talk.view().rooms.map((room) => room.key)),
      has: (key, author) => this.following.has(key) || author === env.me()?.key,
      save: (text) => env.save('news', text),
    });
  }
  private connect(saved: string): void {
    try {
      this.connected = readConnections(JSON.parse(saved), this.connected);
    } catch {}
  }
  start(saved: Partial<Record<Kept, string>>): void {
    if (saved.connections) this.connect(saved.connections);
    this.following.load(saved.lists);
    this.talk.load(saved.talk);
    this.news.load(saved.news);
    this.arrange();
    const check = () => {
      if (this.talk.isUsed || this.following.view().some((e) => e.source && e.on)) void this.listen();
      else void this.readFeeds();
    };
    check();
    this.checks = setInterval(check, AGAIN);
  }
  // What is saved under each name.
  text(name: Kept): string {
    if (name === 'connections') return JSON.stringify(this.connected);
    return { lists: this.following, talk: this.talk, news: this.news }[name].text;
  }
  // The app is also open somewhere else, and this was saved there.
  reload(name: Kept, saved: string): void {
    if (name === 'lists') this.following.load(saved);
    else if (name === 'talk') this.talk.load(saved);
    else if (name === 'news') this.news.load(saved);
    else {
      this.connect(saved);
      this.disconnect();
    }
    this.arrange();
    void this.findTalked();
  }

  private async use<T>(work: (network: Asking) => Promise<T>): Promise<T> {
    const network = (this.network ??= { thread: this.env.openNetwork(this.connected), uses: 0 });
    clearTimeout(network.timer);
    network.uses++;
    try {
      const { thread } = network;
      return await work({
        community: async (address) => {
          const community = await thread.ask('community', address);
          this.news.hear(community);
          this.shared.hear(community);
          this.looks.set(community.key, { at: Date.now(), answered: true });
          this.env.changed();
          return community;
        },
        profile: (address) => thread.ask('profile', address),
        away: (...errand) => thread.ask('away', ...errand),
        standing: (cid) => thread.ask('standing', cid),
        text: (cid) => thread.ask('text', cid),
        say: (...post) => thread.ask('say', ...post),
        takeBack: (...post) => thread.ask('takeBack', ...post),
        revise: (...post) => thread.ask('revise', ...post),
        vote: (...post) => thread.ask('vote', ...post),
        answer: (answers) => thread.ask('answer', answers),
        giveUp: () => thread.ask('giveUp'),
        resolve: (address) => thread.ask('resolve', address),
        voteSync: (criteria, rpcUrl) => thread.ask('voteSync', criteria, rpcUrl),
        voteEligibility: (criteria, rpcUrl, wallet) => thread.ask('voteEligibility', criteria, rpcUrl, wallet),
        votePrepare: (criteria, rpcUrl, votes) => thread.ask('votePrepare', criteria, rpcUrl, votes),
        votePublish: (criteria, rpcUrl, payload) => thread.ask('votePublish', criteria, rpcUrl, payload),
      });
    } finally {
      if (!--network.uses) network.timer = setTimeout(() => this.disconnect(network), IDLE);
    }
  }
  private disconnect(network = this.network): void {
    if (!network) return;
    clearTimeout(network.timer);
    network.thread.close();
    if (this.network === network) this.network = undefined;
  }

  // Tell the search thread when the lists or their order have changed.
  private arrange(): void {
    const lists = this.following.lists();
    const state = JSON.stringify(lists);
    if (state === this.sent) return;
    this.sent = state;
    for (const key of this.loaded.keys()) if (!lists.some((l) => l.key === key && l.on)) this.loaded.delete(key);
    this.broken.clear();
    this.env.search({ lists });
  }
  receive(message: FromSearch): void {
    if (!('event' in message)) this.questions.receive(message);
    else if (message.event === 'progress') {
      const { list, ready, kinds, complete, rest } = message;
      if (ready > (this.loaded.get(list)?.ready ?? 0)) this.following.fine(list);
      this.loaded.set(list, { ready, kinds, complete, rest });
      if (complete || rest) void this.findTalked();
      this.env.changed();
    } else if (message.event === 'need') void this.supply(message.list, message.part);
    else {
      this.broken.add(message.list);
      this.env.changed();
    }
  }
  private async supply(key: string, part: number): Promise<void> {
    const manifest = this.following.lists().find((l) => l.key === key)?.manifest;
    const digest = manifest && readManifest(manifest).parts[part]?.sha256;
    if (!digest) return;
    try {
      const kept = await this.env.kept?.get(digest);
      const data = kept ?? (await this.following.part(key, part));
      if (!kept) await this.env.kept?.put(digest, data).catch(() => {});
      this.env.search({ insert: key, part, data });
    } catch (error) {
      this.env.search({ insert: key, part });
      this.following.fail(key, error);
    }
  }
  // The books that people wrote about, wherever they are in the lists.
  private async findTalked(): Promise<void> {
    const ids = [
      ...new Set(
        this.talk
          .view()
          .talk.toReversed()
          .flatMap((m) => m.about),
      ),
    ].slice(0, MAX_TALKED);
    const loaded = [...this.loaded].filter(([, l]) => l.complete || l.rest).map(([key, l]) => key + l.ready);
    const asked = JSON.stringify([ids, loaded]);
    if (asked === this.looked) return;
    this.looked = asked;
    const found = ids.length && loaded.length ? await this.questions.ask('find', ids).catch(() => []) : [];
    if (asked !== this.looked || (!found.length && !this.talked.length)) return;
    this.talked = found.map(toPublicBook);
    this.env.changed();
  }

  // The counts behind each filter, or only behind the one that is named.
  async facets(query: Partial<Question>, only?: FacetName): Promise<Facets> {
    const counted = async (name: FacetName) => [name, await this.questions.ask('facet', name, query)] as const;
    if (only) return Object.fromEntries([await counted(only)]);
    const groups = await Promise.all(facetNames.map(counted));
    return { ...Object.fromEntries(groups), list: await this.questions.ask('counts', query) };
  }

  // The cover of the book in row `n` of a list, if it came with one.
  async cover(key: string, n: number): Promise<Bytes | undefined> {
    const found = this.following.pack(key, n);
    if (!found) return undefined;
    const { pack, base, get } = found;
    const open = this.packs.get(pack.sha256) ?? this.openPack(pack, () => (base === undefined ? get() : this.env.read(base, pack)));
    // The one that was used last goes to the end, and the first one out is the oldest.
    this.packs.delete(pack.sha256);
    this.packs.set(pack.sha256, open);
    for (const old of this.packs.keys()) if (this.packs.size > OPEN_PACKS) this.packs.delete(old);
    try {
      return (await open)[n - pack.first];
    } catch (error) {
      this.packs.delete(pack.sha256);
      throw error;
    }
  }
  private async openPack(pack: Pack, get: () => Promise<Bytes>): Promise<(Bytes | undefined)[]> {
    const kept = await this.env.kept?.get(pack.sha256);
    const data = kept ?? (await get());
    if ((await sha256(data)) !== pack.sha256) throw Error('integrity');
    if (!kept) await this.env.kept?.put(pack.sha256, data).catch(() => {});
    return decodePack(data, pack);
  }

  // The search thread stopped. A new one, if there is one, has to be told everything again.
  stopped(again: boolean): void {
    this.questions.stop();
    this.loaded.clear();
    this.sent = '';
    if (again) this.arrange();
    else for (const { key, on } of this.following.lists()) if (on) this.broken.add(key);
    this.env.changed();
  }

  view(): {
    lists: ListInfo[];
    catalogue: CatalogueInfo | null;
    suggestions: Suggestion[];
    news: NewSource[];
    shared: SharedSource[];
    talk: Message[];
    topics: Message[];
    talked: PublicBook[];
    rooms: RoomInfo[];
  } {
    const lists = this.following.view().map(({ key, on, problem, checking, manifest, source, direct, local, feed }): ListInfo => {
      const { ready = 0, kinds = [], complete = false, rest } = this.loaded.get(key) ?? {};
      const post = source?.post;
      let status: ListStatus = 'ready';
      if (problem === 'gone') status = 'gone';
      else if (!on) status = 'off';
      else if (this.broken.has(key)) status = 'broken';
      else if (checking && !ready) status = 'checking';
      else if (problem && !complete) status = problem;
      else if (!complete && !rest) status = 'loading';
      const { name = post?.name ?? '', about = post?.about ?? '', created = post?.created ?? '', count = post?.count ?? 0, rights = null } = manifest ?? {};
      return {
        key,
        name: key === BUILT_IN ? ARCHIVE : name,
        about,
        created,
        count,
        ready,
        kinds,
        mixed: manifest?.schema === SCHEMA_V4,
        on,
        status,
        rights,
        ...(direct && { directUrl: direct.url }),
        ...(local && { local }),
        ...(feed && { feed: { url: feed.url, at: feed.at } }),
        ...(source &&
          post && {
            from: {
              community: source.community,
              title: source.title,
              author: source.author,
              post: source.cid,
              timestamp: source.timestamp,
              sha256: post.sha256 ?? '',
              at: post.at ?? [],
            },
          }),
      };
    });
    const using = lists.filter((l) => l.on && l.status !== 'gone' && (l.ready || !['network', 'integrity', 'format', 'checking'].includes(l.status)));
    const loaded = using.map((l) => this.loaded.get(l.key));
    const rest = loaded.reduce((n, l) => n + (l?.rest ?? 0), 0);
    return {
      lists,
      catalogue: using.length
        ? {
            count: using.reduce((n, l) => n + l.count, 0),
            ready: using.reduce((n, l) => n + l.ready, 0),
            complete: loaded.every((l) => l?.complete),
            failed: using.every((l) => l.status === 'broken'),
            ...(rest && loaded.every((l) => l?.complete || l?.rest) && { rest }),
          }
        : null,
      suggestions: this.following.suggestions().map(({ key, manifest: { schema, name, about, count } }) => ({
        key,
        name: key === BUILT_IN ? ARCHIVE : name,
        about,
        count,
        mixed: schema === SCHEMA_V4,
      })),
      news: this.news.view(),
      shared: this.shared.view().flatMap((source) => (this.talk.takenBack.has(source.cid) ? [] : { ...source, ...this.talk.votesFor(source.cid, source.votes) })),
      ...this.talk.view(),
      talked: this.talked,
    };
  }

  async look(address: string): Promise<Looked> {
    try {
      return await this.following.look(String(address).slice(0, 300));
    } catch (error) {
      return { reason: reasons.find((r) => r === messageOf(error)) ?? 'worker' };
    }
  }
  // Somebody's profile. The Mac app asks its own node instead, which also reaches people at home.
  async person(address: string): Promise<Seen> {
    try {
      return await this.use((network) => network.profile(String(address).slice(0, 300)));
    } catch (error) {
      const reason = messageOf(error);
      return { reason: reason === 'other' ? reason : (reasons.find((r) => r === reason) ?? 'worker') };
    }
  }
  // The reader's own profile, on the node at this address.
  away = (...errand: Parameters<Asking['away']>): Promise<Answered> => this.use((network) => network.away(...errand));
  add = async (key: string): Promise<boolean> => {
    // One that was pointed out, perhaps before the app was last opened. Its community has to be read again first.
    const community = this.shared.communityOf(key) ?? this.news.communityOf(key);
    if (community && !this.following.isOffered(key)) await this.following.look(community).catch(() => {});
    const added = this.following.add(key);
    if (added && this.news.hide([key])) this.env.changed();
    return added;
  };
  // Only for something that the app has seen, with the count that the community gave.
  vote = (cid: string, on: boolean): Promise<Said> => {
    const source = this.shared.view().find((s) => s.cid === cid);
    return source ? this.talk.vote(source.community, cid, on, this.talk.votesFor(cid, source.votes).votes) : Promise.resolve({ reason: 'format' });
  };
  discover = async (communities: string[], again = false): Promise<number> => {
    const wanted = [...new Set(communities)].slice(0, MAX_LOOKS);
    const since = Date.now() - RECENT;
    const next = wanted.filter((address) => again || (this.looks.get(address)?.at ?? 0) < since);
    const read = async () => {
      for (let address = next.shift(); address; address = next.shift()) {
        const answered = await this.use((network) => network.community(address!)).then(
          () => true,
          () => false,
        );
        this.looks.set(address, { at: Date.now(), answered });
      }
    };
    await Promise.all([read(), read(), read()]);
    return wanted.filter((address) => !this.looks.get(address)?.answered).length;
  };
  hideNews = (keys: string[]): Promise<boolean> => {
    const hidden = this.news.hide(keys);
    if (hidden) this.env.changed();
    return Promise.resolve(hidden);
  };
  drop = (key: string): Promise<boolean> => {
    const dropped = this.following.drop(key);
    this.news.unfollow();
    return Promise.resolve(dropped);
  };
  leave = (community: string): Promise<boolean> => {
    const left = this.talk.leave(community);
    this.news.unfollow();
    return Promise.resolve(left);
  };
  turn = (key: string, on: boolean): Promise<boolean> => Promise.resolve(typeof on === 'boolean' && this.following.turn(key, on));
  move = (key: string, to: number): Promise<boolean> => Promise.resolve(this.following.move(key, to));
  // The lists' communities are read for their lists, and their messages come along. The others are only read for messages.
  listen = async (): Promise<boolean> => {
    void this.readFeeds();
    await Promise.all([this.following.check(), this.talk.check(new Set(this.following.communities().map((c) => c.key)))]);
    return true;
  };
  check = async (): Promise<boolean> => {
    await this.listen();
    this.env.search({ again: 'missing' });
    return true;
  };
  connections = (): Promise<Connections> => Promise.resolve(this.connected);
  setConnections = async (next: Connections): Promise<boolean> => {
    const connections = readConnections(next);
    if (JSON.stringify(connections) !== JSON.stringify(next)) return false;
    this.connected = connections;
    await this.env.save('connections', JSON.stringify(connections));
    // The next question opens a new one, with these settings.
    this.disconnect();
    this.env.changed();
    return true;
  };
  // Assemble the verified bytes of any followed list from local cache (falling back to network/built-in)
  // so a reader can export a static mirror or take over an offline indexer.
  async collectBuilt(key: string, overrides?: { name?: string; about?: string }): Promise<{ built: BuiltList; missingParts: number }> {
    const manifestText = this.following.manifestOf(key);
    if (!manifestText) throw Error('missing');
    const manifest = readManifest(manifestText);
    const base = this.following.baseOf(key);
    const parts: { sha256: string; bytes: number; count: number; data: Bytes; cid?: string }[] = [];
    let missingParts = 0;
    for (let i = 0; i < manifest.parts.length; i++) {
      const part = manifest.parts[i];
      let data = await this.env.kept?.get(part.sha256);
      if (!data) {
        try {
          data = base && this.env.readPart ? await this.env.readPart(base, part) : await this.following.part(key, i);
          if ((await sha256(data)) !== part.sha256) throw Error('integrity');
          await this.env.kept?.put(part.sha256, data).catch(() => {});
        } catch {
          missingParts++;
          continue;
        }
      } else if ((await sha256(data)) !== part.sha256) {
        missingParts++;
        continue;
      }
      parts.push({ ...part, data });
    }
    if (!parts.length) throw Error('missing');
    const covers: { sha256: string; bytes: number; first: number; count: number; data: Bytes }[] = [];
    for (const pack of manifest.covers) {
      let data = await this.env.kept?.get(pack.sha256);
      if (!data) {
        try {
          data = base ? await this.env.read(base, pack) : await this.following.coverPackBytes(key, pack);
          if ((await sha256(data)) !== pack.sha256) continue;
          await this.env.kept?.put(pack.sha256, data).catch(() => {});
        } catch {
          continue;
        }
      }
      covers.push({ ...pack, data });
    }
    const nextName = overrides?.name?.trim() || manifest.name;
    const nextAbout = overrides?.about !== undefined ? overrides.about.trim() : manifest.about;
    // Preserve exact original manifest bytes whenever metadata and contents are unchanged so
    // existing hosted mirrors keep matching the announced SHA-256 digest.
    if (missingParts === 0 && nextName === manifest.name && nextAbout === manifest.about && covers.length === manifest.covers.length) {
      const manifestBytes = new TextEncoder().encode(manifestText);
      return {
        built: {
          manifest: manifestText,
          manifestSha256: await sha256(manifestBytes),
          manifestBytes: manifestBytes.length,
          parts,
          covers,
        },
        missingParts: 0,
      };
    }
    const built = await rebuildFromParts({ ...manifest, count: parts.reduce((n, p) => n + p.count, 0) }, parts, covers, {
      name: nextName,
      about: nextAbout,
      created: manifest.created,
    });
    return { built, missingParts };
  }

  async mirror(key: string, overrides?: { name?: string; about?: string }): Promise<MirrorBundle> {
    const { built, missingParts } = await this.collectBuilt(key, overrides);
    const manifest = readManifest(built.manifest);
    const source = this.following.sourceOfEntry(key);
    return {
      name: manifest.name,
      count: manifest.count,
      files: mirrorFiles(built, source && { community: source.community, author: source.author, post: source.cid }),
      missingParts,
    };
  }

  async unfollowCommunity(address: string): Promise<number> {
    const typed = address.trim();
    if (!typed) return 0;
    let removed = this.following.dropCommunity(typed);
    if (!removed && isName(typed.toLowerCase())) {
      try {
        const key = await this.resolveCommunityKey(typed);
        removed = this.following.dropCommunity(key);
      } catch {}
    }
    this.news.unfollow();
    return removed;
  }

  private async verifyHttpsMirror(baseUrl: string, expectedSha256: string): Promise<boolean> {
    const fetcher = this.env.fetch ?? globalThis.fetch;
    if (!fetcher) return false;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const res = await fetcher(baseUrl + 'manifest.json', { signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (!res.ok) return false;
      const bytes = new Uint8Array(await res.arrayBuffer());
      return (await sha256(bytes)) === expectedSha256;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  private async resolveCommunityKey(address: string): Promise<string> {
    const typed = address.trim();
    const named = typed.toLowerCase();
    if (isKey(typed)) return typed;
    if (isName(named)) return this.use((network) => network.resolve(named));
    throw Error('address');
  }

  private async publishBuilt(
    built: BuiltList,
    communityAddress: string,
    at: readonly string[] = [],
    pinIpfs = false,
  ): Promise<Said & { ipfsCid?: string; needsHosting?: boolean }> {
    const communityKey = await this.resolveCommunityKey(communityAddress);
    let ready = built;
    const rawPlaces = [...new Set(at.map((p) => p.trim()).filter(Boolean))];
    if (rawPlaces.some((p) => !isPlace(p))) throw Error('place');
    const verifiedPlaces: string[] = [];
    for (const place of rawPlaces) {
      if (place.startsWith('https:')) {
        if (await this.verifyHttpsMirror(place, ready.manifestSha256)) verifiedPlaces.push(place);
      } else {
        const cid = place.slice(5);
        try {
          const text = await this.use((network) => network.text(cid));
          if ((await sha256(new TextEncoder().encode(text))) === ready.manifestSha256) verifiedPlaces.push(place);
        } catch {}
      }
    }
    let ipfsCid: string | undefined;
    let content: string | undefined;
    if (verifiedPlaces.length) {
      content = await composePost(ready, verifiedPlaces);
    } else if (rawPlaces.length) {
      // Supplied mirrors do not serve this exact manifest yet. Pin to IPFS when enabled so
      // readers get a verifiable manifest, otherwise refuse instead of posting a broken mirror URL.
      if (pinIpfs && this.env.pinIpfs) {
        const pinned = await pinListToIpfs(ready, this.env.pinIpfs);
        ready = pinned.built;
        ipfsCid = pinned.manifestCid;
        content = await composePost(ready, [`ipfs:${ipfsCid}`]);
      } else {
        return { reason: 'mirror-mismatch', needsHosting: true };
      }
    } else {
      content = await composePost(ready, []);
      if (!content && pinIpfs && this.env.pinIpfs) {
        const pinned = await pinListToIpfs(ready, this.env.pinIpfs);
        ready = pinned.built;
        ipfsCid = pinned.manifestCid;
        content = await composePost(ready, [`ipfs:${ipfsCid}`]);
      }
    }
    if (!content) return { reason: 'hosting', needsHosting: true };
    const manifest = readManifest(ready.manifest);
    // Keep our own published parts cached immediately so re-following works offline.
    for (const p of ready.parts) await this.env.kept?.put(p.sha256, p.data).catch(() => {});
    const title = `${manifest.name}: ${manifest.count.toLocaleString('en')} ${manifest.schema === SCHEMA_V4 ? 'file' : 'book'}${manifest.count === 1 ? '' : 's'}`;
    // A newer version goes into the post that is there, so it keeps its votes and what people wrote about it.
    const author = this.env.me()?.key ?? '';
    const before = await this.use((network) => network.community(communityKey))
      .then(({ posts }) => newest(posts).find((source) => source.key === keyOf(author, manifest.name)))
      .catch(() => undefined);
    const said = await this.talk.publishRaw(communityKey, { title, text: content }, () => void this.listen(), before?.cid);
    return { ...said, ...(ipfsCid && { ipfsCid }) };
  }

  // One-click indexer takeover: re-publish a verified cached catalogue under the reader's own key.
  async continueList(request: ContinueRequest): Promise<Said & { ipfsCid?: string; needsHosting?: boolean }> {
    try {
      const { built, missingParts } = await this.collectBuilt(request.key, {
        name: request.name,
        about: request.about,
      });
      if (missingParts > 0) return { reason: 'incomplete' };
      return await this.publishBuilt(built, request.community, request.at ?? [], request.pinIpfs ?? true);
    } catch (error) {
      return { reason: error instanceof Error ? error.message : 'worker' };
    }
  }

  // A list that stays on this device. Nobody else learns about it, unless the reader shares it.
  // One at a time: each starts from what the one before it left.
  addBooks(request: AddBooksRequest): Promise<Added> {
    const added = this.adding.then(() => this.addNow(request));
    this.adding = added.catch(() => {});
    return added;
  }
  private async addNow({ name, about, books, feed, ...request }: AddBooksRequest): Promise<Added> {
    // The same feed again is the source that is there.
    const same = feed && !request.into ? this.following.view().find((e) => e.feed?.url === feed.url)?.key : undefined;
    if (same) this.following.turn(same, true);
    const into = request.into ?? same;
    const valid = books.filter((b) => validBook(b));
    const { kept } = this.env;
    if (!valid.length || !(into || name.trim())) return { ok: false, reason: 'empty' };
    if (!kept) return { ok: false, reason: 'disk' };
    const own = into ? this.following.localManifest(into) : undefined;
    if (into && !own) return { ok: false, reason: 'gone' };
    const all = new Map<string, Book>();
    try {
      for (const part of own?.parts ?? []) {
        const data = await kept.get(part.sha256);
        if (!data) return { ok: false, reason: 'gone' };
        for (const book of decodePart(await unpackPart(data), part.count)) all.set(book.id, book);
      }
    } catch {
      return { ok: false, reason: 'disk' };
    }
    for (const book of valid) all.set(book.id, book);
    const built = await buildList([...all.values()], own ?? { name, about });
    try {
      for (const part of built.parts) await kept.put(part.sha256, part.data);
    } catch {
      return { ok: false, reason: 'disk' };
    }
    const added = await this.following.addLocal(built.manifest, built.manifestSha256, into, feed);
    // A feed brings something every day, and each time a part takes the place of another.
    if (added.ok && feed && kept.drop) {
      const needed = this.following.parts();
      for (const { sha256: old } of own?.parts ?? []) if (!needed.has(old)) await kept.drop(old).catch(() => {});
    }
    // Some of its torrents may still be missing.
    if (added.ok && feed && !request.into) void this.readFeeds();
    return added;
  }
  // What is new in the feeds that the reader has turned on.
  private async readFeeds(): Promise<void> {
    await Promise.all(this.following.view().flatMap(({ on, feed }) => (on && feed && !this.reading.has(feed.url) ? this.readFeed(feed) : [])));
  }
  private async readFeed({ url, seen }: Feed): Promise<void> {
    this.reading.add(url);
    try {
      const fetcher = this.env.fetch ?? globalThis.fetch.bind(globalThis);
      const reply = await fetcher(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(30_000) });
      const data = reply.ok ? await readUpTo(reply, MAX_FEED) : undefined;
      const text = new TextDecoder().decode(data);
      if (!data || !isFeed(text)) return;
      const silent = new Set<string>();
      for (let known = seen; ;) {
        const found = await readItems(text, reply.url || url, { fetch: fetcher, ask: this.env.askAround }, new Set([...known, ...silent]), ROUND);
        const now = found.seen.filter((id) => !silent.has(id));
        const feed = { url, seen: now, at: Date.now() };
        // The reader may have turned it off or removed it in the meantime.
        const entry = this.following.view().find((e) => e.feed?.url === url);
        if (!entry?.on || this.closed) return;
        if (!found.books.length) this.following.noteFeed(feed);
        else if (!(await this.addBooks({ name: '', about: '', books: found.books, into: entry.key, feed })).ok) return;
        for (const id of found.silent) silent.add(id);
        const news = found.silent.length + now.filter((id) => !known.includes(id)).length;
        if (!news || found.waiting <= found.silent.length) return;
        known = now;
      }
    } catch {
      // The site is down or the reader is offline. It is read again later.
    } finally {
      this.reading.delete(url);
    }
  }
  // Books by their ID, from whichever list has them.
  find = async (ids: readonly string[]): Promise<PublicBook[]> => (await this.questions.ask('find', ids)).map(toPublicBook);

  // Tell the community where a source was shared that something is wrong with a file in it.
  async reportListing(request: ReportListingRequest): Promise<Said> {
    const source = this.following.sourceOfEntry(request.listKey);
    if (!source) return { reason: 'built-in' };
    const reason = request.reason.trim().slice(0, 120);
    const details = request.details.trim().slice(0, 2000);
    if (!reason) return { reason: 'format' };
    // Below the source itself, where everybody who thinks about adding it can read it.
    const { community, cid } = source;
    if (this.talk.view().topics.some((m) => m.cid === cid && m.community === community)) {
      const text = [`${reason}: ${request.title} (${request.bookId})`, ...(details ? ['', details] : [])].join('\n');
      return this.talk.say({ community, title: '', text, parent: cid });
    }
    const lines = [
      `Listing report: ${reason}`,
      `Book: ${request.title} (${request.bookId})`,
      `Collection: ${source.post.name} (${source.author})`,
      `Shared in: ${source.cid}`,
      ...(details ? ['', details] : []),
    ];
    return this.talk.publishRaw(source.community, {
      title: `Report listing: ${request.title.slice(0, 120)}`,
      text: lines.join('\n'),
    });
  }

  voteSync = (criteria: CriteriaDocument, rpcUrl: string) => this.use((network) => network.voteSync(criteria, rpcUrl));
  voteEligibility = (criteria: CriteriaDocument, rpcUrl: string, wallet: string) => this.use((network) => network.voteEligibility(criteria, rpcUrl, wallet));
  votePrepare = (criteria: CriteriaDocument, rpcUrl: string, votes: VoteEntry[]) => this.use((network) => network.votePrepare(criteria, rpcUrl, votes));
  votePublish = (criteria: CriteriaDocument, rpcUrl: string, payload: { voter: string; votes: VoteEntry[]; blockNumber: number; signature: string }) =>
    this.use((network) => network.votePublish(criteria, rpcUrl, payload));

  open = (address: string): Promise<Opened> => openLink(address.slice(0, MAX_LINK), this.env.fetch ?? globalThis.fetch.bind(globalThis), this.env.askAround);

  // A collection at an address, which is checked there and read from there.
  async addDirectShard(shardUrl: string, expectedSha256?: string): Promise<Added> {
    const clean = shardUrl.trim().endsWith('/') ? shardUrl.trim() : shardUrl.trim() + '/';
    const fetcher = this.env.fetch ?? globalThis.fetch.bind(globalThis);
    try {
      const reply = await fetcher(clean + 'manifest.json', { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(15_000) });
      if (!reply.ok) return { ok: false, reason: 'network' };
      const data = await readUpTo(reply, MAX_MANIFEST);
      if (!data) return { ok: false, reason: 'integrity' };
      const text = new TextDecoder().decode(data);
      const digest = await sha256(new TextEncoder().encode(text));
      if (expectedSha256 && digest !== expectedSha256) return { ok: false, reason: 'integrity' };
      readManifest(text);
      const key = this.following.addDirect(clean, text, digest);
      return key ? { ok: true, key } : { ok: false, reason: 'full' };
    } catch {
      return { ok: false, reason: 'network' };
    }
  }

  followCommunity = (address: string, limit = 8) => this.following.followCommunity(address, limit);

  close(): void {
    this.closed = true;
    clearInterval(this.checks);
    this.disconnect();
    this.questions.stop();
  }
}
