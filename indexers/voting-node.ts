// Live BSIP-18 Pubsub Voting node powered by @bitsocial/pubsub-voting over
// pkc-js's shared Helia/libp2p gossipsub node. Runs inside the ESM network worker
// (desktop/src/network-worker.ts and src/web/bitsocial.ts) so main.cjs stays light.
import { BsoResolver } from '@bitsocial/bso-resolver';
import { EIP712_SIGNATURE_TYPE, PubsubVoter, ballotTypedData, criteriaCid, topicFor } from '@bitsocial/pubsub-voting';
import type { Contest, Criteria, HeliaInstance, NameResolver, Vote, VoteSigner } from '@bitsocial/pubsub-voting';
import { createPublicClient, defineChain, http } from 'viem';
import type { ChainClient } from '@bitsocial/pubsub-voting';
import type { CriteriaDocument, LiveTallyRow, VoteEntry } from '../directories/voting.ts';
import { ethereum } from '../src/lib/network.ts';

export type PreparedBallot = {
  blockNumber: number;
  criteriaCid: string;
  topic: string;
  typedDataJson: string;
};

export type LiveContestResult = {
  contestId: string;
  cid: string;
  topic: string;
  ranking: LiveTallyRow[];
  peers: number;
};

export type LivePublishResult = {
  cid: string;
  recipientCount: number;
  blockNumber: number;
  ranking: LiveTallyRow[];
};

export type LiveEligibilityResult = {
  eligible: boolean;
  score: string;
  error?: string;
  checks: { leaf: number; type: string; satisfied?: boolean; score?: string; error?: string }[];
};

const toLibVotes = (votes: readonly VoteEntry[]): Vote[] =>
  votes.map((v) => ({
    community: { publicKey: v.communityPublicKey, ...(v.communityName && { name: v.communityName }) },
    vote: v.vote,
  }));

const toLiveRows = (contest: Contest): LiveTallyRow[] =>
  (contest.tally?.ranking ?? []).map((row) => ({
    publicKey: row.community.publicKey,
    ...(row.community.name && { name: row.community.name }),
    weight: Number(row.weight),
    chainVerified: row.chainVerified,
    ...(row.nameResolved !== undefined && { nameResolved: row.nameResolved }),
  }));

function makeChainClient(chainId: number, rpcUrl: string): ChainClient {
  const chain = defineChain({
    id: chainId,
    name: chainId === 1 ? 'Ethereum' : chainId === 8453 ? 'Base' : chainId === 84532 ? 'Base Sepolia' : `Chain ${chainId}`,
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: { default: { http: [rpcUrl] } },
  });
  return createPublicClient({ chain, transport: http(rpcUrl) }) as unknown as ChainClient;
}

export class VotingNode {
  private readonly helia: HeliaInstance;
  private readonly rpcByChain = new Map<number, string>();
  private readonly clients = new Map<string, ChainClient>();
  private readonly resolvers: NameResolver[];
  private readonly contests = new Map<string, Contest>();
  private voter: PubsubVoter | undefined;

  constructor(helia: HeliaInstance) {
    this.helia = helia;
    this.resolvers = ethereum.map((provider) => new BsoResolver({ key: `bso-${provider}`, provider }) as unknown as NameResolver);
  }

  private getClient(chainId: number, rpcUrl: string): ChainClient {
    this.rpcByChain.set(chainId, rpcUrl);
    const key = `${chainId}:${rpcUrl}`;
    let client = this.clients.get(key);
    if (!client) {
      client = makeChainClient(chainId, rpcUrl);
      this.clients.set(key, client);
    }
    return client;
  }

  private ensureVoter(): PubsubVoter {
    this.voter ??= new PubsubVoter({
      helia: this.helia,
      chains: ({ chainId }) => {
        const rpc = this.rpcByChain.get(chainId);
        return rpc ? this.getClient(chainId, rpc) : undefined;
      },
      nameResolvers: this.resolvers,
      dataPath: false,
    });
    return this.voter;
  }

  private async openContest(criteria: CriteriaDocument, rpcUrl: string): Promise<{ contest: Contest; cid: string; topic: string }> {
    this.getClient(criteria.bucketChainId, rpcUrl);
    const voter = this.ensureVoter();
    const doc = criteria as unknown as Criteria;
    const topic = await topicFor(doc);
    const cid = (await criteriaCid(doc)).toString();
    let contest = this.contests.get(topic);
    if (!contest) {
      contest = await voter.createContest({ criteria: doc });
      contest.on('error', () => {});
      this.contests.set(topic, contest);
    }
    return { contest, cid, topic };
  }

  async syncContest(criteria: CriteriaDocument, rpcUrl: string): Promise<LiveContestResult> {
    const { contest, cid, topic } = await this.openContest(criteria, rpcUrl);
    await contest.update();
    const pubsub = (this.helia.libp2p.services as { pubsub?: { getSubscribers?: (t: string) => unknown[] } }).pubsub;
    const peers = pubsub?.getSubscribers?.(topic)?.length ?? 0;
    return {
      contestId: criteria.contestId,
      cid,
      topic,
      ranking: toLiveRows(contest),
      peers,
    };
  }

  async checkEligibility(criteria: CriteriaDocument, rpcUrl: string, wallet: string): Promise<LiveEligibilityResult> {
    const { contest } = await this.openContest(criteria, rpcUrl);
    const res = await contest.checkEligibility({ address: wallet as `0x${string}` });
    return {
      eligible: res.eligible,
      score: res.eligible ? String(res.score) : '0',
      ...(!res.eligible && res.error && { error: res.error }),
      checks: res.checks.map((c) => ({
        leaf: c.leaf,
        type: c.type,
        satisfied: c.satisfied,
        ...(c.score !== undefined && { score: String(c.score) }),
        ...(c.error && { error: c.error }),
      })),
    };
  }

  async prepareBallot(criteria: CriteriaDocument, rpcUrl: string, votes: readonly VoteEntry[]): Promise<PreparedBallot> {
    const client = this.getClient(criteria.bucketChainId, rpcUrl);
    const head = Number(await client.getBlockNumber());
    const bucket = Math.floor(head / criteria.blocksPerBucket);
    const blockNumber = bucket * criteria.blocksPerBucket;
    const doc = criteria as unknown as Criteria;
    const cidObj = await criteriaCid(doc);
    const topic = await topicFor(doc);
    const typed = ballotTypedData({
      criteriaCid: cidObj.bytes,
      chainId: criteria.bucketChainId,
      votes: toLibVotes(votes),
      blockNumber,
    });
    const typedDataJson = JSON.stringify(typed, (_k, v: unknown) => (typeof v === 'bigint' ? v.toString() : v));
    return { blockNumber, criteriaCid: cidObj.toString(), topic, typedDataJson };
  }

  async publishBallot(
    criteria: CriteriaDocument,
    rpcUrl: string,
    payload: { voter: string; votes: readonly VoteEntry[]; blockNumber: number; signature: string },
  ): Promise<LivePublishResult> {
    const { contest } = await this.openContest(criteria, rpcUrl);
    await contest.update();
    const voter = this.ensureVoter();
    const doc = criteria as unknown as Criteria;
    const signer: VoteSigner = {
      address: () => payload.voter as `0x${string}`,
      signBallot: (typedData) => {
        if (Number(typedData.message.blockNumber) !== payload.blockNumber) {
          throw Error(`Bucket advanced to ${String(typedData.message.blockNumber)}; please sign again.`);
        }
        return { type: EIP712_SIGNATURE_TYPE, signature: payload.signature as `0x${string}` };
      },
    };
    const vote = await voter.createContestVote({ criteria: doc, votes: toLibVotes(payload.votes), signer });
    vote.on('error', () => {});
    const outcome = await vote.publish();
    return {
      cid: outcome.cid.toString(),
      recipientCount: outcome.recipientCount,
      blockNumber: outcome.bundle.blockNumber,
      ranking: toLiveRows(contest),
    };
  }

  async close(): Promise<void> {
    this.contests.clear();
    const v = this.voter;
    this.voter = undefined;
    if (v) await v.destroy().catch(() => {});
  }
}
