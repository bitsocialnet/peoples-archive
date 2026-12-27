// BSIP-19 Format 1 directory snapshots, defaults files, deterministic total
// ranking, revision monotonicity checks, and top-3 slot merging.
import { isKey, isName } from '../indexers/network.ts';

export type DirectoryCandidate = {
  address: string;
  publicKey?: string;
  score?: number;
  addedAt?: number;
  owner?: string;
  nsfw?: boolean;
  tags?: string[];
};

export type DirectorySnapshot = {
  schemaVersion: 1;
  revision: number;
  directoryCode: string;
  description?: string;
  tags?: string[];
  rules?: string[];
  createdAt?: number;
  updatedAt?: number;
  communities: DirectoryCandidate[];
};

export type DirectoryDefault = {
  directoryCode: string;
  title: string;
  description?: string;
  tags?: string[];
  rules?: string[];
  features?: Record<string, unknown>;
};

export type DirectoryDefaultsFile = {
  schemaVersion?: number;
  revision?: number;
  title: string;
  description: string;
  createdAt?: number;
  updatedAt?: number;
  directories: Record<string, DirectoryDefault>;
};

export const isDirectoryCode = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 64 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(v);

const isCandidateAddress = (v: unknown): v is string => typeof v === 'string' && (isKey(v.trim()) || isName(v.trim().toLowerCase()));

// BSIP-10 name equivalence: names compare case-insensitively; key addresses compare exact.
export const normalizeAddress = (address: string): string => {
  const trimmed = address.trim();
  return isKey(trimmed) ? trimmed : trimmed.toLowerCase();
};

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);
const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const stringArray = (v: unknown, max = 64): string[] | undefined =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, max) : undefined;

function parseCandidate(raw: unknown): DirectoryCandidate | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  if (!isCandidateAddress(r.address)) return undefined;
  const address = isKey(r.address.trim()) ? r.address.trim() : r.address.trim().toLowerCase();
  const publicKey = typeof r.publicKey === 'string' && isKey(r.publicKey.trim()) ? r.publicKey.trim() : undefined;
  const score = isFiniteNumber(r.score) ? r.score : undefined;
  const addedAt = isInt(r.addedAt) && r.addedAt >= 0 ? r.addedAt : undefined;
  const owner = typeof r.owner === 'string' && r.owner.trim() ? r.owner.trim().slice(0, 120) : undefined;
  const nsfw = typeof r.nsfw === 'boolean' ? r.nsfw : undefined;
  const tags = stringArray(r.tags, 24);
  return {
    address,
    ...(publicKey && { publicKey }),
    ...(score !== undefined && { score }),
    ...(addedAt !== undefined && { addedAt }),
    ...(owner && { owner }),
    ...(nsfw !== undefined && { nsfw }),
    ...(tags && { tags }),
  };
}

// Parse and validate a BSIP-19 Format 1 directory snapshot.
// Per BSIP-19, live snapshots MUST contain at least one valid candidate; `allowEmpty`
// is only for local bootstrapping defaults before any candidate has joined.
export function parseSnapshot(raw: unknown, expectedCode?: string, { allowEmpty = false } = {}): DirectorySnapshot {
  const data = typeof raw === 'string' ? (JSON.parse(raw) as unknown) : raw;
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('Invalid directory snapshot.');
  const obj = data as Record<string, unknown>;
  if (obj.schemaVersion !== 1) throw Error('Unsupported directory schemaVersion (expected 1).');
  if (!isInt(obj.revision) || obj.revision < 1) throw Error('Invalid directory revision.');
  if (!isDirectoryCode(obj.directoryCode)) throw Error('Invalid directoryCode.');
  if (expectedCode && obj.directoryCode !== expectedCode) throw Error(`directoryCode ${obj.directoryCode} does not match ${expectedCode}.`);
  if (!Array.isArray(obj.communities)) throw Error('Missing communities array.');

  const communities: DirectoryCandidate[] = [];
  const seenAddresses = new Set<string>();
  const seenKeys = new Set<string>();
  for (const item of obj.communities) {
    const candidate = parseCandidate(item);
    if (!candidate) continue;
    const norm = normalizeAddress(candidate.address);
    if (seenAddresses.has(norm) || (candidate.publicKey && seenKeys.has(candidate.publicKey))) continue;
    seenAddresses.add(norm);
    if (candidate.publicKey) seenKeys.add(candidate.publicKey);
    communities.push(candidate);
  }
  if (!allowEmpty && communities.length === 0) throw Error('Directory snapshot has no valid candidates.');

  const description = typeof obj.description === 'string' ? obj.description.trim().slice(0, 600) : undefined;
  const tags = stringArray(obj.tags, 32);
  const rules = stringArray(obj.rules, 32);
  const createdAt = isInt(obj.createdAt) && obj.createdAt >= 0 ? obj.createdAt : undefined;
  const updatedAt = isInt(obj.updatedAt) && obj.updatedAt >= 0 ? obj.updatedAt : undefined;
  return {
    schemaVersion: 1,
    revision: obj.revision,
    directoryCode: obj.directoryCode,
    ...(description && { description }),
    ...(tags && { tags }),
    ...(rules && { rules }),
    ...(createdAt !== undefined && { createdAt }),
    ...(updatedAt !== undefined && { updatedAt }),
    communities,
  };
}

// Parse a BSIP-19 defaults file (`<namespace>-directories-defaults.json`).
export function parseDefaults(raw: unknown): DirectoryDefaultsFile {
  const data = typeof raw === 'string' ? (JSON.parse(raw) as unknown) : raw;
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('Invalid directory defaults file.');
  const obj = data as Record<string, unknown>;
  if (typeof obj.title !== 'string' || !obj.title.trim()) throw Error('Defaults file missing title.');
  if (typeof obj.description !== 'string') throw Error('Defaults file missing description.');
  if (!obj.directories || typeof obj.directories !== 'object' || Array.isArray(obj.directories)) throw Error('Defaults file missing directories map.');

  const directories: Record<string, DirectoryDefault> = {};
  for (const [code, value] of Object.entries(obj.directories as Record<string, unknown>)) {
    if (!isDirectoryCode(code) || !value || typeof value !== 'object' || Array.isArray(value)) continue;
    const entry = value as Record<string, unknown>;
    if (entry.directoryCode !== code) continue;
    if (typeof entry.title !== 'string' || !entry.title.trim()) continue;
    const description = typeof entry.description === 'string' ? entry.description.trim().slice(0, 600) : undefined;
    const tags = stringArray(entry.tags, 32);
    const rules = stringArray(entry.rules, 32);
    const features = entry.features && typeof entry.features === 'object' && !Array.isArray(entry.features) ? (entry.features as Record<string, unknown>) : undefined;
    directories[code] = {
      directoryCode: code,
      title: entry.title.trim().slice(0, 120),
      ...(description && { description }),
      ...(tags && { tags }),
      ...(rules && { rules }),
      ...(features && { features }),
    };
  }
  if (!Object.keys(directories).length) throw Error('Defaults file defines no valid directories.');
  return {
    ...(isInt(obj.schemaVersion) && { schemaVersion: obj.schemaVersion }),
    ...(isInt(obj.revision) && { revision: obj.revision }),
    title: obj.title.trim().slice(0, 120),
    description: obj.description.trim().slice(0, 600),
    ...(isInt(obj.createdAt) && { createdAt: obj.createdAt }),
    ...(isInt(obj.updatedAt) && { updatedAt: obj.updatedAt }),
    directories,
  };
}

// BSIP-19 deterministic total ranking:
//   1. `score` descending (absent = 0)
//   2. `addedAt` ascending (absent sorts after every present timestamp)
//   3. `address` ascending by UTF-16 code units (never locale collation)
export function rankCandidates(candidates: readonly DirectoryCandidate[]): DirectoryCandidate[] {
  return [...candidates].sort((a, b) => {
    const scoreDiff = (b.score ?? 0) - (a.score ?? 0);
    if (scoreDiff !== 0) return scoreDiff;
    const aAdded = a.addedAt ?? Number.POSITIVE_INFINITY;
    const bAdded = b.addedAt ?? Number.POSITIVE_INFINITY;
    if (aAdded !== bAdded) return aAdded - bAdded;
    return a.address < b.address ? -1 : a.address > b.address ? 1 : 0;
  });
}

export const winnerOf = (snapshot: DirectorySnapshot): DirectoryCandidate | undefined => rankCandidates(snapshot.communities)[0];

// People's Archive rule (roadmap.md): read lists from the first three ranked communities
// in a slot and merge them, so losing the #1 winner costs no books.
export const topCandidates = (snapshot: DirectorySnapshot, count = 3): DirectoryCandidate[] => rankCandidates(snapshot.communities).slice(0, count);

export type RevisionResult =
  | { status: 'updated'; snapshot: DirectorySnapshot; winnerChanged: boolean; previousWinner?: DirectoryCandidate; nextWinner?: DirectoryCandidate }
  | { status: 'same'; snapshot: DirectorySnapshot }
  | { status: 'stale'; snapshot: DirectorySnapshot }
  | { status: 'conflict'; snapshot: DirectorySnapshot };

function addressSetKey(snapshot: DirectorySnapshot): string {
  return snapshot.communities
    .map((c) => normalizeAddress(c.address))
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .join('\n');
}

// BSIP-19 snapshot revision enforcement.
export function applyRevision(current: DirectorySnapshot | undefined, incoming: DirectorySnapshot): RevisionResult {
  if (!current) return { status: 'updated', snapshot: incoming, winnerChanged: false, nextWinner: winnerOf(incoming) };
  if (incoming.revision < current.revision) return { status: 'stale', snapshot: current };
  const prevWinner = winnerOf(current);
  const nextWinner = winnerOf(incoming);
  if (incoming.revision === current.revision) {
    const sameSet = addressSetKey(current) === addressSetKey(incoming);
    const sameWinner = (prevWinner ? normalizeAddress(prevWinner.address) : '') === (nextWinner ? normalizeAddress(nextWinner.address) : '');
    if (!sameSet || !sameWinner) return { status: 'conflict', snapshot: current };
    return { status: 'same', snapshot: incoming };
  }
  const winnerChanged = (prevWinner ? normalizeAddress(prevWinner.address) : '') !== (nextWinner ? normalizeAddress(nextWinner.address) : '');
  return { status: 'updated', snapshot: incoming, winnerChanged, previousWinner: prevWinner, nextWinner };
}
