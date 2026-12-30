// Pluggable BSIP-19 directory registry manager, change-of-winner tracking, and
// BSIP-18 Curator Pass (CPASS) vote state. Works in both browsers and Node.
import { isKey, isName } from '../indexers/address.ts';
import { applyRevision, isDirectoryCode, normalizeAddress, parseDefaults, parseSnapshot, rankCandidates, topCandidates, winnerOf } from './format.ts';
import type { DirectoryCandidate, DirectoryDefault, DirectoryDefaultsFile, DirectorySnapshot } from './format.ts';
import { CURATOR_PASS, NAMESPACE, buildCriteriaManifest, chainName, shippedDefaults, shippedSnapshots } from './shipped.ts';
import type { CuratorPass } from './shipped.ts';
import { deriveDirectoryCriteria, tallyBundles } from './voting.ts';
import type { CriteriaDocument, LiveTallyRow, SignedVoteBundle, TallyRow } from './voting.ts';

// BSIP-19 refresh cadence: at most once an hour after success, retry after 1 minute, 10s timeout.
const REFRESH_OK_MS = 60 * 60_000;
const REFRESH_FAIL_MS = 60_000;
const FETCH_TIMEOUT_MS = 10_000;
const MAX_SOURCES = 12;

export type DirectorySource = {
  id: string;
  name: string;
  namespace: string;
  // Optional HTTPS folder ending with `/` hosting `<namespace>-directories-defaults.json`,
  // OR empty for purely decentralized local + BSIP-18 pubsub-voted directories.
  baseUrl: string;
  enabled: boolean;
  builtIn?: boolean;
};

// Tracked per-directory subscription provenance per BSIP-19.
// Actual subscriptions always store the exact community address, never the directory code.
export type DirectorySubscription = {
  sourceId: string;
  code: string;
  subscribedAddresses: string[];
  acknowledgedWinner: string;
  acknowledgedRevision: number;
  autoSwitch: boolean;
  // If autoSwitch moved a subscription, keep the previous address so Undo restores it.
  previousAddress?: string;
};

type WinnerNotice = {
  sourceId: string;
  code: string;
  title: string;
  currentAddress: string;
  newWinner: DirectoryCandidate;
  revision: number;
};

export type DirectorySlotView = {
  sourceId: string;
  sourceName: string;
  namespace: string;
  code: string;
  title: string;
  description: string;
  tags: string[];
  rules: string[];
  group?: 'media' | 'mission';
  kind?: string;
  suggestedFlairs?: string[];
  revision: number;
  candidates: DirectoryCandidate[];
  winner: DirectoryCandidate | null;
  // Top 3 ranked communities whose lists are merged by People's Archive.
  topThree: DirectoryCandidate[];
  tally: TallyRow[];
  nominations: TallyRow[];
  contest?: { contestId: string; cid: string; topic: string; isTest: boolean; peers?: number };
  subscription?: DirectorySubscription;
  winnerNotice?: WinnerNotice;
  lastError?: string;
};

type CuratorPassConfig = {
  name: string;
  symbol: string;
  annualUsd: number;
  threeYearUsd: number;
  chainId: number;
  chainName: string;
  contract: string;
  rpcUrl: string;
  // Whether the reader named another contract than the one that comes with the app.
  isCustom: boolean;
};

export type DirectoriesView = {
  sources: DirectorySource[];
  slots: DirectorySlotView[];
  pass: CuratorPassConfig;
  lastChecked: number;
  checking: boolean;
};

type SavedState = {
  sources: DirectorySource[];
  defaults: Record<string, DirectoryDefaultsFile>;
  snapshots: Record<string, DirectorySnapshot>;
  subscriptions: Record<string, DirectorySubscription>;
  votes: Record<string, SignedVoteBundle[]>;
  passContract?: string;
  passChainId?: number;
  passRpcUrl?: string;
};

const BUILT_IN_SOURCE: DirectorySource = {
  id: 'built-in',
  name: 'People’s Archive (decentralized)',
  namespace: NAMESPACE,
  baseUrl: '',
  enabled: true,
  builtIn: true,
};

const slotKey = (sourceId: string, code: string) => `${sourceId}:${code}`;

// What comes with the app.
const included = () => ({
  defaults: new Map<string, DirectoryDefaultsFile>([[BUILT_IN_SOURCE.id, shippedDefaults]]),
  snapshots: new Map<string, DirectorySnapshot>(Object.entries(shippedSnapshots).map(([code, snap]) => [slotKey(BUILT_IN_SOURCE.id, code), snap])),
});

const isHttpsBase = (v: string): boolean => {
  if (!v || v.length > 300 || !URL.canParse(v)) return false;
  const u = new URL(v);
  return u.protocol === 'https:' && !u.username && !u.password && !u.search && !u.hash && v.endsWith('/');
};

export type SubscriptionSync = {
  // Gives how many of its lists are followed now, and which ones this added.
  follow: (address: string) => Promise<{ followed?: number; keys?: string[] } | void>;
  unfollow: (address: string) => Promise<unknown>;
  // Drops one list.
  drop: (key: string) => unknown;
};

export class DirectoryRegistry {
  private sources: DirectorySource[] = [BUILT_IN_SOURCE];
  private defaults = included().defaults;
  private snapshots = included().snapshots;
  private subscriptions = new Map<string, DirectorySubscription>();
  private votes = new Map<string, SignedVoteBundle[]>();
  private liveTallies = new Map<string, { rows: LiveTallyRow[]; peers: number }>();
  private contests = new Map<string, { criteria: CriteriaDocument; contestId: string; cid: string; topic: string; isTest: boolean }>();
  private errors = new Map<string, string>();
  private lastFetch = new Map<string, { at: number; ok: boolean }>();
  private pendingAutoSwitches = new Map<string, { sourceId: string; code: string; snapshot: DirectorySnapshot }>();
  // The pass that comes with this version of the app.
  private readonly pass: CuratorPass;
  private passContract: string;
  private passChainId: number;
  private passRpcUrl: string;
  private checking = false;
  private lastChecked = 0;

  private readonly env: {
    fetch?: typeof fetch;
    save: (text: string) => void | Promise<void>;
    sync?: SubscriptionSync;
    changed: () => void;
  };

  constructor(env: { fetch?: typeof fetch; save: (text: string) => void | Promise<void>; sync?: SubscriptionSync; changed: () => void; pass?: CuratorPass }) {
    this.env = env;
    this.pass = env.pass ?? CURATOR_PASS;
    ({ contract: this.passContract, chainId: this.passChainId, rpcUrl: this.passRpcUrl } = this.pass);
  }

  private get isCustomPass(): boolean {
    return this.passContract.toLowerCase() !== this.pass.contract.toLowerCase();
  }

  private get fetcher(): typeof fetch {
    return this.env.fetch ?? globalThis.fetch.bind(globalThis);
  }

  // Also for what another tab saved while this one was open.
  load(savedText?: string): void {
    if (savedText) {
      try {
        const parsed = JSON.parse(savedText) as Partial<SavedState>;
        ({ defaults: this.defaults, snapshots: this.snapshots } = included());
        this.subscriptions.clear();
        this.votes.clear();
        if (Array.isArray(parsed.sources) && parsed.sources.length) {
          const valid = parsed.sources.filter(
            (s) => s && typeof s.id === 'string' && isDirectoryCode(s.namespace) && (s.id === BUILT_IN_SOURCE.id || isHttpsBase(s.baseUrl)),
          );
          const normalized = valid.map((s) => (s.id === BUILT_IN_SOURCE.id ? { ...BUILT_IN_SOURCE, enabled: s.enabled } : s));
          const hasBuiltIn = normalized.some((s) => s.id === BUILT_IN_SOURCE.id);
          this.sources = hasBuiltIn ? normalized : [BUILT_IN_SOURCE, ...normalized];
          for (const known of [this.defaults, this.snapshots])
            for (const key of known.keys()) if (!this.sources.some((s) => key === s.id || key.startsWith(s.id + ':'))) known.delete(key);
        }
        if (parsed.defaults && typeof parsed.defaults === 'object') {
          for (const [id, def] of Object.entries(parsed.defaults)) {
            try {
              const parsedDef = parseDefaults(def);
              if (id === BUILT_IN_SOURCE.id && (parsedDef.revision ?? 0) < (shippedDefaults.revision ?? 0)) continue;
              this.defaults.set(id, parsedDef);
            } catch {}
          }
        }
        if (parsed.snapshots && typeof parsed.snapshots === 'object') {
          for (const [key, snap] of Object.entries(parsed.snapshots)) {
            try {
              const parsedSnap = parseSnapshot(snap, undefined, { allowEmpty: key.startsWith(BUILT_IN_SOURCE.id + ':') });
              const current = this.snapshots.get(key);
              if (!current || parsedSnap.revision >= current.revision) this.snapshots.set(key, parsedSnap);
            } catch {}
          }
        }
        if (parsed.subscriptions && typeof parsed.subscriptions === 'object') {
          for (const [key, sub] of Object.entries(parsed.subscriptions)) {
            if (sub && typeof sub.code === 'string' && Array.isArray(sub.subscribedAddresses)) this.subscriptions.set(key, sub);
          }
        }
        if (parsed.votes && typeof parsed.votes === 'object') {
          for (const [key, list] of Object.entries(parsed.votes)) {
            if (Array.isArray(list)) this.votes.set(key, list);
          }
        }
        this.usePass(
          typeof parsed.passContract === 'string' && /^0x[0-9a-fA-F]{40}$/.test(parsed.passContract) ? parsed.passContract : '',
          parsed.passChainId,
          typeof parsed.passRpcUrl === 'string' && URL.canParse(parsed.passRpcUrl) ? parsed.passRpcUrl : undefined,
        );
      } catch {}
    }
    void this.recomputeContests();
  }

  // What is saved.
  get text(): string {
    const state: SavedState = {
      sources: this.sources,
      defaults: Object.fromEntries(this.defaults),
      snapshots: Object.fromEntries(this.snapshots),
      subscriptions: Object.fromEntries(this.subscriptions),
      votes: Object.fromEntries(this.votes),
      // Only a contract that the reader chose is saved. Without one, whichever comes with the app counts, also
      // after an update that brings the first one or replaces it.
      passContract: this.isCustomPass ? this.passContract : '',
      passChainId: this.passChainId,
      passRpcUrl: this.passRpcUrl,
    };
    return JSON.stringify(state);
  }
  private persist(): void {
    void Promise.resolve(this.env.save(this.text)).catch(() => {});
    this.env.changed();
  }

  private async recomputeContests(): Promise<void> {
    this.contests.clear();
    if (!this.passContract) return;
    try {
      const manifest = buildCriteriaManifest(this.passContract, this.passChainId, this.passChainId !== 1);
      const derived = await deriveDirectoryCriteria(manifest, NAMESPACE);
      for (const [code, info] of derived) {
        this.contests.set(slotKey(BUILT_IN_SOURCE.id, code), {
          criteria: info.criteria,
          contestId: info.criteria.contestId,
          cid: info.cid,
          topic: info.topic,
          isTest: info.isTest,
        });
      }
      this.env.changed();
    } catch {}
  }

  criteriaFor(sourceId: string, code: string): CriteriaDocument | undefined {
    return this.contests.get(slotKey(sourceId, code))?.criteria;
  }

  applyLiveTally(sourceId: string, code: string, rows: LiveTallyRow[], peers = 0): void {
    this.liveTallies.set(slotKey(sourceId, code), { rows, peers });
    this.env.changed();
  }

  // Without a contract, the pass is the one that comes with the app, on its own chain. A server for another chain can't read it.
  private usePass(contract: string, chainId: unknown, rpcUrl?: string): void {
    const chain = typeof chainId === 'number' && Number.isSafeInteger(chainId) && chainId > 0 ? chainId : this.pass.chainId;
    const before = { chainId: this.passChainId, rpcUrl: this.passRpcUrl };
    this.passContract = contract || this.pass.contract;
    this.passChainId = this.isCustomPass ? chain : this.pass.chainId;
    // Only the app's own chain has a server to go back to.
    const usual = this.passChainId !== this.pass.chainId && this.passChainId === before.chainId ? before.rpcUrl : this.pass.rpcUrl;
    this.passRpcUrl = (chain === this.passChainId && rpcUrl) || usual;
  }

  setPassConfig(config: { contract: string; chainId?: number; rpcUrl?: string }): boolean {
    const contract = config.contract.trim();
    if (contract !== '' && !/^0x[0-9a-fA-F]{40}$/.test(contract)) return false;
    if (config.rpcUrl && (!URL.canParse(config.rpcUrl) || !['https:', 'http:'].includes(new URL(config.rpcUrl).protocol))) return false;
    this.usePass(contract, config.chainId, config.rpcUrl);
    this.persist();
    void this.recomputeContests();
    return true;
  }

  // Pluggable custom BSIP-19 directory source management.
  addSource(input: { name: string; namespace: string; baseUrl: string }): { ok: true; source: DirectorySource } | { ok: false; reason: string } {
    const name = input.name.trim().slice(0, 60);
    const namespace = input.namespace.trim().toLowerCase();
    const baseUrl = input.baseUrl.trim().endsWith('/') ? input.baseUrl.trim() : input.baseUrl.trim() + '/';
    if (!name) return { ok: false, reason: 'Give this directory source a name.' };
    if (!isDirectoryCode(namespace)) return { ok: false, reason: 'Namespace must be lowercase letters, digits, or hyphens (for example: books-coop).' };
    if (!isHttpsBase(baseUrl)) return { ok: false, reason: 'Directory source URL must be a plain https:// folder address.' };
    if (this.sources.length >= MAX_SOURCES) return { ok: false, reason: `At most ${MAX_SOURCES} directory sources can be added.` };
    if (this.sources.some((s) => s.baseUrl === baseUrl && s.namespace === namespace)) return { ok: false, reason: 'This directory source is already added.' };
    const id = `${namespace}-${Date.now().toString(36)}`;
    const source: DirectorySource = { id, name, namespace, baseUrl, enabled: true };
    this.sources = [...this.sources, source];
    this.persist();
    return { ok: true, source };
  }

  toggleSource(id: string, enabled: boolean): boolean {
    const found = this.sources.find((s) => s.id === id);
    if (!found || found.enabled === enabled) return false;
    this.sources = this.sources.map((s) => (s.id === id ? { ...s, enabled } : s));
    this.persist();
    return true;
  }

  removeSource(id: string): boolean {
    const found = this.sources.find((s) => s.id === id);
    if (!found || found.builtIn) return false;
    this.sources = this.sources.filter((s) => s.id !== id);
    this.defaults.delete(id);
    for (const key of this.snapshots.keys()) if (key.startsWith(id + ':')) this.snapshots.delete(key);
    this.persist();
    return true;
  }

  private async fetchJson(url: string): Promise<unknown> {
    const reply = await this.fetcher(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!reply.ok) throw Error(`HTTP ${reply.status}`);
    return reply.json();
  }

  async refresh(force = false): Promise<void> {
    if (this.checking) return;
    this.checking = true;
    this.env.changed();
    const now = Date.now();
    try {
      for (const source of this.sources) {
        if (!source.enabled || !source.baseUrl) continue;
        const last = this.lastFetch.get(source.id);
        if (!force && last && now - last.at < (last.ok ? REFRESH_OK_MS : REFRESH_FAIL_MS)) continue;
        let sourceOk = true;
        try {
          const defUrl = `${source.baseUrl}${source.namespace}-directories-defaults.json`;
          const def = parseDefaults(await this.fetchJson(defUrl));
          this.defaults.set(source.id, def);
          this.errors.delete(source.id);
        } catch (error) {
          sourceOk = false;
          // Preserve shipped/cached defaults per BSIP-19.
          this.errors.set(source.id, error instanceof Error ? error.message : 'network');
        }
        const def = this.defaults.get(source.id);
        if (def) {
          await Promise.all(
            Object.keys(def.directories).map(async (code) => {
              const key = slotKey(source.id, code);
              try {
                const snapUrl = `${source.baseUrl}${source.namespace}-${code}-directory.json`;
                const incoming = parseSnapshot(await this.fetchJson(snapUrl), code);
                const result = applyRevision(this.snapshots.get(key), incoming);
                if (result.status === 'updated' || result.status === 'same') {
                  this.snapshots.set(key, result.snapshot);
                  this.errors.delete(key);
                  this.handleWinnerChange(source.id, code, result.snapshot);
                } else if (result.status === 'conflict') {
                  this.errors.set(key, 'Conflicting directory revision rejected.');
                }
              } catch (error) {
                sourceOk = false;
                this.errors.set(key, error instanceof Error ? error.message : 'network');
              }
            }),
          );
        }
        this.lastFetch.set(source.id, { at: Date.now(), ok: sourceOk });
      }
      await this.reconcileAutoSwitches();
      this.lastChecked = Date.now();
    } finally {
      this.checking = false;
      this.persist();
    }
  }

  // Record a user's subscription from a directory slot (always storing exact addresses per BSIP-19).
  recordSubscription(sourceId: string, code: string, addresses: readonly string[]): void {
    const key = slotKey(sourceId, code);
    const snap = this.snapshots.get(key);
    const winner = snap ? winnerOf(snap) : undefined;
    const clean = [...new Set(addresses.map(normalizeAddress).filter(Boolean))];
    if (!clean.length) return;
    const prev = this.subscriptions.get(key);
    this.subscriptions.set(key, {
      sourceId,
      code,
      subscribedAddresses: [...new Set([...(prev?.subscribedAddresses ?? []), ...clean])],
      acknowledgedWinner: winner ? normalizeAddress(winner.address) : (prev?.acknowledgedWinner ?? clean[0]),
      acknowledgedRevision: snap?.revision ?? prev?.acknowledgedRevision ?? 1,
      autoSwitch: prev?.autoSwitch ?? false,
    });
    this.persist();
  }

  private isUsed(address: string): boolean {
    return [...this.subscriptions.values()].some((sub) => sub.subscribedAddresses.includes(address));
  }

  private knownTargetsFor(snap: DirectorySnapshot | undefined, address: string): string[] {
    const norm = normalizeAddress(address);
    const out = [address];
    const match = snap?.communities.find((c) => normalizeAddress(c.address) === norm);
    if (match?.publicKey && match.publicKey !== address) out.push(match.publicKey);
    for (const other of this.snapshots.values()) {
      const m = other.communities.find((c) => normalizeAddress(c.address) === norm);
      if (m?.publicKey && !out.includes(m.publicKey)) out.push(m.publicKey);
    }
    return out;
  }

  // The lists that this added, or nothing if none of these could be followed.
  private async followAny(targets: readonly string[]): Promise<string[] | undefined> {
    if (!this.env.sync) return [];
    for (const target of targets) {
      try {
        const res = await this.env.sync.follow(target);
        if (res?.followed !== undefined && res.followed <= 0) continue;
        return res?.keys ?? [];
      } catch {}
    }
    return undefined;
  }

  // For communities that were just replaced, once that is saved.
  private async unfollowUnused(snap: DirectorySnapshot, addresses: readonly string[]): Promise<void> {
    if (!this.env.sync) return;
    for (const address of addresses.map(normalizeAddress)) {
      if (this.isUsed(address)) continue;
      const targets = this.knownTargetsFor(snap, address);
      for (const target of targets) await this.env.sync.unfollow(target).catch(() => {});
      // The reader may have chosen it again while this waited, here or in another tab.
      if (this.isUsed(address)) await this.followAny(targets);
    }
  }

  // BSIP-19 change-of-winner handling: never move subscriptions unless opt-in autoSwitch is on.
  private handleWinnerChange(sourceId: string, code: string, snapshot: DirectorySnapshot): void {
    const key = slotKey(sourceId, code);
    const sub = this.subscriptions.get(key);
    const winner = winnerOf(snapshot);
    if (!sub || !winner || snapshot.revision <= sub.acknowledgedRevision) return;
    const winnerNorm = normalizeAddress(winner.address);
    if (sub.subscribedAddresses.includes(winnerNorm)) {
      // Winner returned to an address the user already tracks — acknowledge quietly per BSIP-19.
      sub.acknowledgedWinner = winnerNorm;
      sub.acknowledgedRevision = snapshot.revision;
      return;
    }
    if (sub.autoSwitch) {
      if (this.env.sync) {
        // Defer mutation until reconcileAutoSwitches() confirms the new community is reachable.
        this.pendingAutoSwitches.set(key, { sourceId, code, snapshot });
      } else {
        sub.previousAddress = sub.acknowledgedWinner;
        sub.subscribedAddresses = [winnerNorm];
        sub.acknowledgedWinner = winnerNorm;
        sub.acknowledgedRevision = snapshot.revision;
      }
    }
  }

  // Execute any queued auto-switches against real list subscriptions before committing them.
  async reconcileAutoSwitches(): Promise<void> {
    if (!this.env.sync || !this.pendingAutoSwitches.size) return;
    const queued = [...this.pendingAutoSwitches.entries()];
    this.pendingAutoSwitches.clear();
    for (const [key, { snapshot }] of queued) {
      const sub = this.subscriptions.get(key);
      const winner = winnerOf(snapshot);
      if (!sub || !sub.autoSwitch || !winner || snapshot.revision <= sub.acknowledgedRevision) continue;
      const winnerNorm = normalizeAddress(winner.address);
      if (sub.subscribedAddresses.includes(winnerNorm)) continue;
      const previous = [...sub.subscribedAddresses];
      const added = await this.followAny(this.knownTargetsFor(snapshot, winner.address));
      if (added === undefined) continue;
      // Another tab may have saved while this one waited. It may have made the same switch, turned this
      // off or chosen something else, and then that counts.
      const now = this.subscriptions.get(key);
      if (!now?.autoSwitch || now.acknowledgedRevision >= snapshot.revision || now.subscribedAddresses.join() !== previous.join()) {
        // The reader may have had other lists from there already. Those stay.
        if (!this.isUsed(winnerNorm)) for (const list of added) this.env.sync.drop(list);
        continue;
      }
      now.previousAddress = now.acknowledgedWinner;
      now.subscribedAddresses = [winnerNorm];
      now.acknowledgedWinner = winnerNorm;
      now.acknowledgedRevision = snapshot.revision;
      this.persist();
      await this.unfollowUnused(snapshot, previous);
    }
  }

  resolveWinnerNotice(
    sourceId: string,
    code: string,
    choice: 'switch' | 'keep-both' | 'keep-current' | 'undo',
    snap = this.snapshots.get(slotKey(sourceId, code)),
  ): boolean {
    const sub = this.subscriptions.get(slotKey(sourceId, code));
    const winner = snap ? winnerOf(snap) : undefined;
    if (!sub || !snap) return false;
    if (choice === 'undo' && sub.previousAddress) {
      sub.subscribedAddresses = [sub.previousAddress];
      sub.acknowledgedWinner = sub.previousAddress;
      sub.autoSwitch = false;
      delete sub.previousAddress;
      this.persist();
      return true;
    }
    if (!winner) return false;
    const winnerNorm = normalizeAddress(winner.address);
    if (choice === 'switch') sub.subscribedAddresses = [winnerNorm];
    else if (choice === 'keep-both') sub.subscribedAddresses = [...new Set([...sub.subscribedAddresses, winnerNorm])];
    sub.acknowledgedWinner = winnerNorm;
    sub.acknowledgedRevision = snap.revision;
    this.persist();
    return true;
  }

  // Apply a user's winner-change choice to actual followed lists before acknowledging it.
  async applyWinnerChoice(sourceId: string, code: string, choice: 'switch' | 'keep-both' | 'keep-current' | 'undo'): Promise<boolean> {
    const key = slotKey(sourceId, code);
    const sub = this.subscriptions.get(key);
    const snap = this.snapshots.get(key);
    if (!sub || !snap) return false;
    if (choice === 'keep-current') return this.resolveWinnerNotice(sourceId, code, choice);
    const target = choice === 'undo' ? sub.previousAddress : winnerOf(snap)?.address;
    if (!target) return false;
    if ((await this.followAny(this.knownTargetsFor(snap, target))) === undefined) return false;
    // Another tab may have saved while this one waited. The reader chose this one, so it still counts,
    // but a newer winner is for them to decide on again.
    const now = this.subscriptions.get(key);
    if (!now) return false;
    const previous = [...now.subscribedAddresses];
    if (choice === 'undo') now.previousAddress = target;
    this.resolveWinnerNotice(sourceId, code, choice, snap);
    if (choice !== 'keep-both') await this.unfollowUnused(snap, previous);
    return true;
  }

  setAutoSwitch(sourceId: string, code: string, enabled: boolean): boolean {
    const key = slotKey(sourceId, code);
    const sub = this.subscriptions.get(key);
    if (!sub) return false;
    sub.autoSwitch = enabled;
    this.persist();
    return true;
  }

  // Record a verified signed BSIP-18 ballot (or nomination) locally for display in the slot tally.
  recordVote(sourceId: string, code: string, bundle: SignedVoteBundle): boolean {
    if (!bundle.votes.length || !bundle.votes.every((v) => isKey(v.communityPublicKey) && (!v.communityName || isName(v.communityName.toLowerCase())))) {
      return false;
    }
    const key = slotKey(sourceId, code);
    const list = this.votes.get(key) ?? [];
    this.votes.set(key, [...list, bundle]);
    this.persist();
    return true;
  }

  // Import a direct Format 1 JSON snapshot (e.g. local testing or offline handoff) into a source.
  importSnapshot(sourceId: string, raw: unknown): { ok: true; snapshot: DirectorySnapshot } | { ok: false; reason: string } {
    try {
      const snap = parseSnapshot(raw);
      const key = slotKey(sourceId, snap.directoryCode);
      const res = applyRevision(this.snapshots.get(key), snap);
      if (res.status === 'stale') return { ok: false, reason: 'Snapshot has an older revision than the one already stored.' };
      if (res.status === 'conflict') return { ok: false, reason: 'Snapshot conflicts with another copy of the same revision.' };
      this.snapshots.set(key, res.snapshot);
      this.handleWinnerChange(sourceId, snap.directoryCode, res.snapshot);
      this.persist();
      return { ok: true, snapshot: res.snapshot };
    } catch (error) {
      return { ok: false, reason: error instanceof Error ? error.message : 'Invalid snapshot' };
    }
  }

  view(): DirectoriesView {
    const slots: DirectorySlotView[] = [];
    for (const source of this.sources) {
      if (!source.enabled) continue;
      const defFile = this.defaults.get(source.id);
      const entries: DirectoryDefault[] = defFile ? Object.values(defFile.directories) : [];
      for (const def of entries) {
        const key = slotKey(source.id, def.directoryCode);
        const snap = this.snapshots.get(key);
        const ranked = snap ? rankCandidates(snap.communities) : [];
        const winner = ranked[0] ?? null;
        const topThree = snap ? topCandidates(snap, 3) : [];
        const localTally = tallyBundles(this.votes.get(key) ?? [], ranked);
        const live = this.liveTallies.get(key);
        const mergedByKey = new Map<string, TallyRow>(localTally.map((row) => [row.publicKey, row]));
        for (const row of live?.rows ?? []) {
          const match = ranked.find(
            (c) => c.publicKey === row.publicKey || (!c.publicKey && row.name && row.nameResolved && normalizeAddress(c.address) === normalizeAddress(row.name)),
          );
          mergedByKey.set(row.publicKey, {
            publicKey: row.publicKey,
            name: row.name && row.nameResolved ? row.name : (match?.address ?? row.name),
            weight: row.weight,
            voters: Math.max(1, mergedByKey.get(row.publicKey)?.voters ?? 1),
            isNomination: !match,
            ...(match && { candidateAddress: match.address }),
            chainVerified: row.chainVerified,
            nameResolved: row.nameResolved,
          });
        }
        const allTally = [...mergedByKey.values()].sort((a, b) => b.weight - a.weight || (a.publicKey < b.publicKey ? -1 : a.publicKey > b.publicKey ? 1 : 0));
        const contestInfo = this.contests.get(key);
        const sub = this.subscriptions.get(key);
        let winnerNotice: WinnerNotice | undefined;
        if (sub && snap && winner && snap.revision > sub.acknowledgedRevision && !sub.subscribedAddresses.includes(normalizeAddress(winner.address))) {
          winnerNotice = {
            sourceId: source.id,
            code: def.directoryCode,
            title: def.title,
            currentAddress: sub.subscribedAddresses[0] ?? sub.acknowledgedWinner,
            newWinner: winner,
            revision: snap.revision,
          };
        }
        const features = def.features ?? {};
        const group = features.group === 'media' || features.group === 'mission' ? features.group : undefined;
        const kind = typeof features.kind === 'string' ? features.kind : undefined;
        const suggestedFlairs = Array.isArray(features.suggestedFlairs)
          ? features.suggestedFlairs.filter((f): f is string => typeof f === 'string' && f.trim().length > 0)
          : undefined;
        slots.push({
          sourceId: source.id,
          sourceName: source.name,
          namespace: source.namespace,
          code: def.directoryCode,
          title: def.title,
          description: def.description ?? snap?.description ?? '',
          tags: snap?.tags ?? def.tags ?? [],
          rules: def.rules ?? snap?.rules ?? [],
          ...(group && { group }),
          ...(kind && { kind }),
          ...(suggestedFlairs?.length && { suggestedFlairs }),
          revision: snap?.revision ?? 0,
          candidates: ranked,
          winner,
          topThree,
          tally: allTally.filter((t) => !t.isNomination),
          nominations: allTally.filter((t) => t.isNomination),
          ...(contestInfo && {
            contest: {
              contestId: contestInfo.contestId,
              cid: contestInfo.cid,
              topic: contestInfo.topic,
              isTest: contestInfo.isTest,
              ...(live && { peers: live.peers }),
            },
          }),
          subscription: sub,
          winnerNotice,
          lastError: this.errors.get(key) ?? this.errors.get(source.id),
        });
      }
    }
    return {
      sources: this.sources,
      slots,
      pass: {
        name: this.pass.name,
        symbol: this.pass.symbol,
        annualUsd: this.pass.annualUsd,
        threeYearUsd: this.pass.threeYearUsd,
        chainId: this.passChainId,
        chainName: chainName(this.passChainId),
        contract: this.passContract,
        rpcUrl: this.passRpcUrl,
        isCustom: this.isCustomPass,
      },
      lastChecked: this.lastChecked,
      checking: this.checking,
    };
  }
}
