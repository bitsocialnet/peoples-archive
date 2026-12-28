// The reader's lists, together with the thread that searches them and the one
// that reads Bitsocial. Both apps hold one of these. They differ in where things
// are kept, and in how a thread is started.
import { readCollection } from '../catalogue/collection.ts';
import type { CollectionManifest } from '../catalogue/collection.ts';
import { decodePack } from '../catalogue/covers.ts';
import { BUILT_IN, readManifest, validBook } from '../catalogue/format.ts';
import type { Book, Pack, Part, Rights } from '../catalogue/format.ts';
import { Questions } from '../catalogue/thread.ts';
import type { FromSearch, Searching, ToSearch } from '../catalogue/thread.ts';
import type { CatalogueInfo, Indexing, ListInfo, ListStatus, Looked, Message, PublicBook, RoomInfo, Said, Seen } from '../src/bridge.ts';
import { defaults, readConnections } from '../src/lib/network.ts';
import type { Connections } from '../src/lib/network.ts';
import { toPublicBook } from '../src/lib/public-book.ts';
import type { Writer } from '../talk/key.ts';
import { Talk } from '../talk/talk.ts';
import type { CriteriaDocument, VoteEntry } from '../directories/voting.ts';
import { isKey, isName } from './address.ts';
import { Following } from './following.ts';
import type { Asking } from './network.ts';
import { isPlace, sha256 } from './post.ts';
import { buildList, composePost, mirrorFiles, pinListToIpfs, rebuildFromParts } from './publish.ts';
import type { BuiltList } from './publish.ts';

// One Bitsocial thread, for as long as the connections stay the same.
export type NetworkThread = { ask: Questions<Asking>['ask']; close: () => void };
type Bytes = Uint8Array<ArrayBuffer>;
type Env = {
  builtIn?: { manifest: string; base: string };
  search: (message: ToSearch) => void;
  openNetwork: (settings: Connections) => NetworkThread;
  // Other defaults, for a mirror that names its own.
  standard?: Connections;
  save: (name: 'lists' | 'connections' | 'talk', text: string) => void | Promise<void>;
  // Who writes here, if somebody does.
  me: () => Writer | undefined;
  changed: () => void;
  // Parts and covers of lists, kept between visits so mirrors and takeovers work offline.
  kept?: { get: (sha256: string) => Promise<Bytes | undefined>; put: (sha256: string, data: Bytes) => Promise<void> };
  // A file that comes with the app.
  read: (base: string, pack: Pack) => Promise<Bytes>;
  // Read a part of the built-in catalogue, for mirroring or continuing it.
  readPart?: (base: string, part: Part) => Promise<Bytes>;
  // Optional IPFS pinning hook (Mac app's Kubo node) for publishing large lists without a web server.
  pinIpfs?: (text: string) => Promise<string>;
  // Optional isolated fetch (used by Electron main process for HTTPS shard/collection fetches).
  fetch?: typeof fetch;
};

export type InspectedCollection =
  | { kind: 'collection'; baseUrl: string; collection: CollectionManifest; added: string[] }
  | { kind: 'manifest'; baseUrl: string; name: string; about: string; count: number; bytes: number; sha256: string; added: boolean }
  | { kind: 'error'; reason: string };

export type MirrorBundle = { name: string; count: number; files: { path: string; data: Bytes }[]; missingParts: number };
export type ContinueRequest = { key: string; community: string; name?: string; about?: string; at?: string[]; pinIpfs?: boolean };
export type PublishListRequest = {
  name: string;
  about: string;
  books: Book[];
  community: string;
  created?: string;
  at?: string[];
  rights?: Rights | null;
  withdrawn?: string[];
  pinIpfs?: boolean;
};
export type MirrorDraftRequest = { name: string; about: string; books: Book[]; created?: string; rights?: Rights | null; withdrawn?: string[] };
export type ReportListingRequest = { listKey: string; bookId: string; title: string; reason: string; details: string };
const OPEN_PACKS = 12;
// The most books that people wrote about to look up.
const MAX_TALKED = 500;
type Loaded = { ready: number; complete: boolean; rest?: number };
const reasons = ['address', 'name', 'unknown', 'timeout'] as const;
const messageOf = (error: unknown) => (error instanceof Error ? error.message : '');
// Close the Bitsocial connection when nothing has used it for a while.
const IDLE = 60_000;
// An app that stays open looks for new versions this often.
const AGAIN = 3 * 60 * 60_000;

export class Lists implements Indexing {
  readonly questions: Questions<Searching>;
  readonly following: Following;
  readonly talk: Talk;
  connected: Connections;
  private readonly env: Env;
  private readonly loaded = new Map<string, Loaded>();
  private readonly broken = new Set<string>();
  private readonly packs = new Map<string, Promise<(Bytes | undefined)[]>>();
  private network: { thread: NetworkThread; uses: number; timer?: ReturnType<typeof setTimeout> } | undefined;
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
        env.changed();
      },
    });
  }
  start(saved: { lists?: string; connections?: string; talk?: string }): void {
    try {
      if (saved.connections) this.connected = readConnections(JSON.parse(saved.connections), this.connected);
    } catch {}
    this.following.load(saved.lists);
    this.talk.load(saved.talk);
    this.arrange();
    const check = () => {
      if (this.talk.isUsed || this.following.view().some((e) => e.source && e.on)) void this.listen();
    };
    check();
    this.checks = setInterval(check, AGAIN);
  }

  private async use<T>(work: (network: Asking) => Promise<T>): Promise<T> {
    const network = (this.network ??= { thread: this.env.openNetwork(this.connected), uses: 0 });
    clearTimeout(network.timer);
    network.uses++;
    try {
      const { thread } = network;
      return await work({
        community: (address) => thread.ask('community', address),
        profile: (address) => thread.ask('profile', address),
        standing: (cid) => thread.ask('standing', cid),
        text: (cid) => thread.ask('text', cid),
        say: (...post) => thread.ask('say', ...post),
        takeBack: (...post) => thread.ask('takeBack', ...post),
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
      const { list, ready, complete, rest } = message;
      if (ready > (this.loaded.get(list)?.ready ?? 0)) this.following.fine(list);
      this.loaded.set(list, { ready, complete, rest });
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

  view(): { lists: ListInfo[]; catalogue: CatalogueInfo | null; canRestore: boolean; talk: Message[]; talked: PublicBook[]; rooms: RoomInfo[] } {
    const lists = this.following.view().map(({ key, on, problem, checking, manifest, source, direct }): ListInfo => {
      const { ready = 0, complete = false, rest } = this.loaded.get(key) ?? {};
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
        name: key === BUILT_IN ? 'Internet Archive' : name,
        about,
        created,
        count,
        ready,
        on,
        status,
        rights,
        ...(direct && { directUrl: direct.url }),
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
      canRestore: !!this.env.builtIn && !this.following.hasBuiltIn,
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
  add = (key: string): Promise<boolean> => Promise.resolve(this.following.add(key));
  drop = (key: string): Promise<boolean> => Promise.resolve(this.following.drop(key));
  turn = (key: string, on: boolean): Promise<boolean> => Promise.resolve(typeof on === 'boolean' && this.following.turn(key, on));
  move = (key: string, to: number): Promise<boolean> => Promise.resolve(this.following.move(key, to));
  // The lists' communities are read for their lists, and their messages come along. The others are only read for messages.
  listen = async (): Promise<boolean> => {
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
    const base = key === BUILT_IN ? this.following.builtInBase() : undefined;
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
    const title = `${manifest.name}: ${manifest.count.toLocaleString('en')} book${manifest.count === 1 ? '' : 's'}`;
    const said = await this.talk.publishRaw(communityKey, { title, text: content }, () => {
      void this.listen();
    });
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

  async mirrorDraft(request: MirrorDraftRequest): Promise<MirrorBundle> {
    const cleanBooks = request.books.filter((b) => validBook(b));
    if (!cleanBooks.length || !request.name.trim()) throw Error('format');
    const built = await buildList(cleanBooks, {
      name: request.name,
      about: request.about,
      created: request.created,
      rights: request.rights ?? null,
      withdrawn: request.withdrawn ?? [],
    });
    const manifest = readManifest(built.manifest);
    return {
      name: manifest.name,
      count: manifest.count,
      files: mirrorFiles(built),
      missingParts: 0,
    };
  }

  // In-app publishing: build a catalogue from user-supplied books and announce it in a community.
  async publishList(request: PublishListRequest): Promise<Said & { ipfsCid?: string; needsHosting?: boolean; built?: BuiltList }> {
    try {
      const cleanBooks = request.books.filter((b) => validBook(b));
      if (!cleanBooks.length || !request.name.trim()) return { reason: 'format' };
      const built = await buildList(cleanBooks, {
        name: request.name,
        about: request.about,
        created: request.created,
        rights: request.rights ?? null,
        withdrawn: request.withdrawn ?? [],
      });
      const result = await this.publishBuilt(built, request.community, request.at ?? [], request.pinIpfs ?? true);
      return { ...result, built };
    } catch (error) {
      return { reason: error instanceof Error ? error.message : 'worker' };
    }
  }

  // Report a book listing to the community that hosts the indexer announcement.
  async reportListing(request: ReportListingRequest): Promise<Said> {
    const source = this.following.sourceOfEntry(request.listKey);
    if (!source) return { reason: 'built-in' };
    const reason = request.reason.trim().slice(0, 120);
    const details = request.details.trim().slice(0, 2000);
    if (!reason) return { reason: 'format' };
    const lines = [
      `Listing report: ${reason}`,
      `Book: ${request.title} (${request.bookId})`,
      `Indexer: ${source.post.name} (${source.author})`,
      `Announcement post: ${source.cid}`,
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

  async inspectCollection(rawUrl: string): Promise<InspectedCollection> {
    const typed = rawUrl.trim();
    if (!typed || !URL.canParse(typed)) return { kind: 'error', reason: 'Enter a valid https:// URL to a collection.json or catalogue folder.' };
    const parsed = new URL(typed);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
      return { kind: 'error', reason: 'Collection URLs must use plain https://.' };
    }
    const fetcher = this.env.fetch ?? globalThis.fetch.bind(globalThis);
    const getText = async (url: string): Promise<string | undefined> => {
      const reply = await fetcher(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(15_000) }).catch(() => undefined);
      return reply?.ok ? reply.text() : undefined;
    };
    const isCollectionFile = parsed.pathname.endsWith('/collection.json');
    const isManifestFile = parsed.pathname.endsWith('/manifest.json');
    const baseUrl = isCollectionFile
      ? typed.slice(0, -'collection.json'.length)
      : isManifestFile
        ? typed.slice(0, -'manifest.json'.length)
        : typed.endsWith('/')
          ? typed
          : typed + '/';
    if (!isManifestFile) {
      const colText = await getText(baseUrl + 'collection.json');
      if (colText) {
        try {
          const collection = readCollection(colText);
          const added = collection.shards.filter((s) => this.following.hasDirect(baseUrl + s.folder)).map((s) => s.folder);
          return { kind: 'collection', baseUrl, collection, added };
        } catch (error) {
          return { kind: 'error', reason: error instanceof Error ? error.message : 'Invalid collection.json' };
        }
      }
    }
    const manifestText = await getText(baseUrl + 'manifest.json');
    if (manifestText) {
      try {
        const m = readManifest(manifestText);
        const bytes = new TextEncoder().encode(manifestText);
        const digest = await sha256(bytes);
        return {
          kind: 'manifest',
          baseUrl,
          name: m.name,
          about: m.about,
          count: m.count,
          bytes: m.parts.reduce((n, p) => n + p.bytes, bytes.length),
          sha256: digest,
          added: this.following.hasDirect(baseUrl),
        };
      } catch (error) {
        return { kind: 'error', reason: error instanceof Error ? error.message : 'Invalid manifest.json' };
      }
    }
    return { kind: 'error', reason: 'No collection.json or manifest.json found at that address.' };
  }

  async addDirectShard(shardUrl: string, expectedSha256?: string): Promise<{ ok: true } | { ok: false; reason: string }> {
    const clean = shardUrl.trim().endsWith('/') ? shardUrl.trim() : shardUrl.trim() + '/';
    const fetcher = this.env.fetch ?? globalThis.fetch.bind(globalThis);
    try {
      const reply = await fetcher(clean + 'manifest.json', { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(15_000) });
      if (!reply.ok) return { ok: false, reason: `Host answered ${reply.status}.` };
      const text = await reply.text();
      const digest = await sha256(new TextEncoder().encode(text));
      if (expectedSha256 && digest !== expectedSha256) return { ok: false, reason: 'Manifest SHA-256 did not match collection.json.' };
      readManifest(text);
      if (!this.following.addDirect(clean, text, digest)) return { ok: false, reason: 'This shard is already added (or list limit reached).' };
      return { ok: true };
    } catch (error) {
      return { ok: false, reason: error instanceof Error ? error.message : 'Could not fetch shard manifest.' };
    }
  }

  followCommunity = (address: string, limit = 8) => this.following.followCommunity(address, limit);

  close(): void {
    clearInterval(this.checks);
    this.disconnect();
    this.questions.stop();
  }
}
