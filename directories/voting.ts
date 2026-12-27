// BSIP-18 Pubsub Voting core: criteria document validation, canonical DAG-CBOR
// encoding, CIDv1 topic derivation, EIP-712 vote typed data, ERC-5192 pass
// verification, and deterministic LWW tally + nomination matching (BSIP-19).
import { encode as encodeCbor } from 'cborg';
import { CID } from 'multiformats/cid';
import { sha256 } from 'multiformats/hashes/sha2';
import { isKey, isName } from '../indexers/address.ts';
import { isDirectoryCode, normalizeAddress } from './format.ts';
import type { DirectoryCandidate } from './format.ts';

const DAG_CBOR_CODEC = 0x71;
// ERC-5192 minimal soulbound NFT interface ID (`supportsInterface(0xb45a3c0e)`).
const ERC5192_INTERFACE_ID = 'b45a3c0e';

type RuleRef = { type: string; [option: string]: unknown };
type GateNode = { rule: RuleRef } | { all: GateNode[] } | { any: GateNode[] };

export type CriteriaDocument = {
  name: string;
  contestId: string;
  voteSchema: { min: number; max: number };
  maxVotesPerAddress: number;
  bucketChainId: number;
  blocksPerBucket: number;
  voteExpiryBuckets: number;
  gate: GateNode;
  weight: RuleRef;
  requires: { rules: string[] };
};

export type CriteriaManifest = {
  name: string;
  description?: string;
  defaults: Omit<CriteriaDocument, 'name' | 'contestId'>;
  contests: { name: string; contestId: string }[];
};

export type VoteEntry = {
  communityPublicKey: string;
  communityName?: string;
  vote: number;
};

export type SignedVoteBundle = {
  criteriaCid: string;
  contestId: string;
  voter: string;
  bucketBlock: number;
  timestamp: number;
  votes: VoteEntry[];
  signature: string;
  weight: number;
};

export type LiveTallyRow = {
  publicKey: string;
  name?: string;
  weight: number;
  chainVerified: boolean;
  nameResolved?: boolean;
};

export type TallyRow = {
  publicKey: string;
  name?: string;
  weight: number;
  voters: number;
  isNomination: boolean;
  candidateAddress?: string;
  chainVerified?: boolean;
  nameResolved?: boolean;
};

const isPosInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 1;
const isEvmAddress = (v: unknown): v is string => typeof v === 'string' && /^0x[0-9a-fA-F]{40}$/.test(v);
const isNonEmpty = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
const hexOf = (bytes: Uint8Array): string => '0x' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

const SUPPORTED_RULES = new Set(['erc5192-min-balance', 'constant']);

function validateRule(ref: unknown): RuleRef {
  if (!ref || typeof ref !== 'object' || Array.isArray(ref)) throw Error('Invalid rule reference.');
  const r = ref as Record<string, unknown>;
  if (!isNonEmpty(r.type)) throw Error('Rule missing type.');
  if (r.type === 'erc5192-min-balance') {
    if (!isEvmAddress(r.contract)) throw Error('erc5192-min-balance requires a valid 20-byte EVM contract address.');
    if (r.min !== undefined && !isPosInt(r.min)) throw Error('erc5192-min-balance min must be a positive integer.');
  } else if (r.type === 'constant') {
    if (r.value !== undefined && !isPosInt(r.value)) throw Error('constant rule value must be a positive integer.');
  }
  return r as RuleRef;
}

function canonicalCbor(value: unknown): Uint8Array {
  return encodeCbor(value, { ignoreUndefinedProperties: true });
}

// Iterative validation of a BSIP-18 gate tree: depth <= 4, nodes <= 16, leaves <= 8,
// no nested all-in-all or any-in-any, no duplicate sibling encodings.
function validateGate(root: unknown): { ruleTypes: string[] } {
  const ruleTypes: string[] = [];
  const stack: { node: unknown; depth: number; parentKind?: 'all' | 'any' }[] = [{ node: root, depth: 1 }];
  let nodeCount = 0;
  let leafCount = 0;

  while (stack.length) {
    const current = stack.pop()!;
    nodeCount++;
    if (nodeCount > 16) throw Error('Gate tree exceeds 16 nodes.');
    if (current.depth > 4) throw Error('Gate tree exceeds depth 4.');
    const { node } = current;
    if (!node || typeof node !== 'object' || Array.isArray(node)) throw Error('Invalid gate node.');
    const keys = Object.keys(node);
    if (keys.length !== 1) throw Error('Gate node must have exactly one key.');
    const [kind] = keys;
    if (kind === 'rule') {
      leafCount++;
      if (leafCount > 8) throw Error('Gate tree exceeds 8 leaves.');
      const ref = validateRule((node as { rule: unknown }).rule);
      ruleTypes.push(ref.type);
    } else if (kind === 'all' || kind === 'any') {
      if (current.parentKind === kind) throw Error(`Nested ${kind} inside ${kind} is invalid in BSIP-18.`);
      const children = (node as Record<string, unknown>)[kind];
      if (!Array.isArray(children) || children.length < 2) throw Error(`Gate ${kind} requires at least 2 children.`);
      const seen = new Set<string>();
      for (const child of children) {
        const key = hexOf(canonicalCbor(child));
        if (seen.has(key)) throw Error(`Duplicate sibling in gate ${kind}.`);
        seen.add(key);
        stack.push({ node: child, depth: current.depth + 1, parentKind: kind });
      }
    } else {
      throw Error(`Unknown gate node type: ${kind}`);
    }
  }
  return { ruleTypes };
}

const CRITERIA_KEYS = [
  'name',
  'contestId',
  'voteSchema',
  'maxVotesPerAddress',
  'bucketChainId',
  'blocksPerBucket',
  'voteExpiryBuckets',
  'gate',
  'weight',
  'requires',
] as const;

export function validateCriteria(raw: unknown): CriteriaDocument {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('Invalid criteria document.');
  const obj = raw as Record<string, unknown>;
  const keys = Object.keys(obj);
  if (keys.length !== CRITERIA_KEYS.length || !CRITERIA_KEYS.every((k) => Object.hasOwn(obj, k))) {
    throw Error('Criteria document must contain exact BSIP-18 fields.');
  }
  if (!isNonEmpty(obj.name) || !isNonEmpty(obj.contestId)) throw Error('Criteria missing name or contestId.');
  const schema = obj.voteSchema as Record<string, unknown> | undefined;
  if (
    !schema ||
    typeof schema !== 'object' ||
    Array.isArray(schema) ||
    Object.keys(schema).length !== 2 ||
    typeof schema.min !== 'number' ||
    !Number.isSafeInteger(schema.min) ||
    typeof schema.max !== 'number' ||
    !Number.isSafeInteger(schema.max) ||
    schema.min > schema.max
  ) {
    throw Error('Invalid voteSchema.');
  }
  if (!isPosInt(obj.maxVotesPerAddress) || !isPosInt(obj.bucketChainId) || !isPosInt(obj.blocksPerBucket) || !isPosInt(obj.voteExpiryBuckets)) {
    throw Error('Criteria integer fields must be positive integers.');
  }
  const { ruleTypes } = validateGate(obj.gate);
  const weight = validateRule(obj.weight);
  const req = obj.requires as Record<string, unknown> | undefined;
  if (
    !req ||
    typeof req !== 'object' ||
    Array.isArray(req) ||
    Object.keys(req).length !== 1 ||
    !Array.isArray(req.rules) ||
    !req.rules.length ||
    !req.rules.every(isNonEmpty)
  ) {
    throw Error('Invalid requires.rules.');
  }
  for (const r of [...ruleTypes, weight.type, ...(req.rules as string[])]) {
    if (!SUPPORTED_RULES.has(r)) throw Error(`Unsupported BSIP-18 rule: ${r}`);
  }
  return obj as CriteriaDocument;
}

// Compute canonical DAG-CBOR CIDv1 (`bafyrei...`) and gossipsub topic (`bitsocial-votes/<cid>`).
export async function deriveCriteriaIdentity(doc: CriteriaDocument): Promise<{ cid: string; cidBytes: Uint8Array; topic: string }> {
  const valid = validateCriteria(doc);
  const bytes = canonicalCbor(valid);
  const digest = await sha256.digest(bytes);
  const cid = CID.createV1(DAG_CBOR_CODEC, digest);
  const text = cid.toString();
  return { cid: text, cidBytes: cid.bytes, topic: `bitsocial-votes/${text}` };
}

// Extract the directory code from a BSIP-19 contestId (e.g. `peoples-archive-dir-books-vote-1`).
function codeFromContestId(contestId: string, namespace: string): string | undefined {
  const escaped = namespace.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`^${escaped}-dir-([a-z0-9]+(?:-[a-z0-9]+)*)-vote(?:-test)?-\\d+$`).exec(contestId);
  return match && isDirectoryCode(match[1]) ? match[1] : undefined;
}

// Derive per-directory BSIP-18 criteria documents from a manifest, rejecting duplicate or unmapped codes.
export async function deriveDirectoryCriteria(
  manifest: CriteriaManifest,
  namespace: string,
): Promise<Map<string, { criteria: CriteriaDocument; cid: string; topic: string; isTest: boolean }>> {
  const out = new Map<string, { criteria: CriteriaDocument; cid: string; topic: string; isTest: boolean }>();
  for (const entry of manifest.contests) {
    const code = codeFromContestId(entry.contestId, namespace);
    if (!code) throw Error(`Contest ID ${entry.contestId} encodes no valid directory code for ${namespace}.`);
    if (out.has(code)) throw Error(`Duplicate contest for directory code ${code}.`);
    const merged = validateCriteria({ ...manifest.defaults, ...entry });
    const { cid, topic } = await deriveCriteriaIdentity(merged);
    out.set(code, { criteria: merged, cid, topic, isTest: /-vote-test-\d+$/.test(entry.contestId) });
  }
  return out;
}

// Build frozen v1 BSIP-18 EIP-712 typed data payload for wallet signing (`eth_signTypedData_v4`),
// byte-identical to `@bitsocial/pubsub-voting`'s `ballotTypedData`.
export function buildVoteTypedData(criteriaCidBytes: Uint8Array, chainId: number, blockNumber: number, votes: readonly VoteEntry[]) {
  return {
    types: {
      EIP712Domain: [
        { name: 'name', type: 'string' },
        { name: 'chainId', type: 'uint256' },
      ],
      Community: [
        { name: 'name', type: 'string' },
        { name: 'publicKey', type: 'string' },
      ],
      Vote: [
        { name: 'community', type: 'Community' },
        { name: 'vote', type: 'int256' },
      ],
      Ballot: [
        { name: 'criteria', type: 'bytes' },
        { name: 'votes', type: 'Vote[]' },
        { name: 'blockNumber', type: 'uint256' },
      ],
    },
    primaryType: 'Ballot' as const,
    domain: {
      name: 'bitsocial-votes',
      chainId,
    },
    message: {
      criteria: hexOf(criteriaCidBytes),
      votes: votes.map((v) => ({
        community: {
          name: v.communityName ?? '',
          publicKey: v.communityPublicKey,
        },
        vote: v.vote,
      })),
      blockNumber,
    },
  };
}

// Check ERC-5192 soulbound pass ownership (`supportsInterface` + `balanceOf`) via JSON-RPC `eth_call`.
export async function checkCuratorPassBalance(
  rpcUrl: string,
  contract: string,
  wallet: string,
  fetchFn: typeof fetch = fetch,
): Promise<{ eligible: boolean; balance: number; supportsErc5192: boolean; error?: string }> {
  if (!isEvmAddress(contract) || !isEvmAddress(wallet)) return { eligible: false, balance: 0, supportsErc5192: false, error: 'Invalid EVM address.' };
  const rpcCall = async (data: string): Promise<string> => {
    const reply = await fetchFn(rpcUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to: contract, data }, 'latest'] }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!reply.ok) throw Error(`RPC ${reply.status}`);
    const body = (await reply.json()) as { result?: string; error?: { message?: string } };
    if (body.error || typeof body.result !== 'string') throw Error(body.error?.message ?? 'RPC call failed');
    return body.result;
  };
  try {
    // supportsInterface(bytes4) selector = 0x01ffc9a7
    const supportsData = '0x01ffc9a7' + ERC5192_INTERFACE_ID.padEnd(64, '0');
    const supportsHex = await rpcCall(supportsData);
    const supportsErc5192 = BigInt(supportsHex === '0x' ? '0x0' : supportsHex) === 1n;
    if (!supportsErc5192) return { eligible: false, balance: 0, supportsErc5192: false };
    // balanceOf(address) selector = 0x70a08231
    const balanceData = '0x70a08231' + wallet.slice(2).toLowerCase().padStart(64, '0');
    const balanceHex = await rpcCall(balanceData);
    const balance = Number(BigInt(balanceHex === '0x' ? '0x0' : balanceHex));
    return { eligible: balance >= 1, balance, supportsErc5192: true };
  } catch (error) {
    return { eligible: false, balance: 0, supportsErc5192: false, error: error instanceof Error ? error.message : 'RPC error' };
  }
}

// Deterministic LWW merge per voter wallet and BSIP-19 candidate/nomination tally.
export function tallyBundles(bundles: readonly SignedVoteBundle[], candidates: readonly DirectoryCandidate[]): TallyRow[] {
  const latestByVoter = new Map<string, SignedVoteBundle>();
  for (const bundle of bundles) {
    const voter = bundle.voter.toLowerCase();
    const prev = latestByVoter.get(voter);
    if (!prev || bundle.bucketBlock > prev.bucketBlock || (bundle.bucketBlock === prev.bucketBlock && bundle.timestamp > prev.timestamp)) {
      latestByVoter.set(voter, bundle);
    }
  }
  const byKey = new Map<string, { weight: number; voters: number; name?: string }>();
  for (const bundle of latestByVoter.values()) {
    if (bundle.weight <= 0) continue;
    for (const entry of bundle.votes) {
      if (!isKey(entry.communityPublicKey) || entry.vote <= 0) continue;
      const cur = byKey.get(entry.communityPublicKey) ?? { weight: 0, voters: 0, name: entry.communityName };
      cur.weight += bundle.weight * entry.vote;
      cur.voters += 1;
      if (!cur.name && entry.communityName && isName(entry.communityName.toLowerCase())) cur.name = entry.communityName.toLowerCase();
      byKey.set(entry.communityPublicKey, cur);
    }
  }
  const rows: TallyRow[] = [];
  for (const [publicKey, stats] of byKey) {
    const match = candidates.find((c) => c.publicKey === publicKey || (!c.publicKey && stats.name && normalizeAddress(c.address) === normalizeAddress(stats.name)));
    rows.push({
      publicKey,
      name: stats.name ?? match?.address,
      weight: stats.weight,
      voters: stats.voters,
      isNomination: !match,
      ...(match && { candidateAddress: match.address }),
    });
  }
  return rows.sort((a, b) => b.weight - a.weight || (a.publicKey < b.publicKey ? -1 : a.publicKey > b.publicKey ? 1 : 0));
}
