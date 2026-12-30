// Reads Bitsocial communities, straight from other people's nodes, and hands
// them what somebody wrote. It has no identity: whoever publishes brings a key.
//
// pkc-js finds the peers that have a community, and checks the community's
// signature and that of every post. It is large, so it loads only when someone
// adds or follows a community, and it runs in a thread of its own.
import { BsoResolver } from '@bitsocial/bso-resolver';
import PKC from '@pkcprotocol/pkc-js';
import type { HeliaInstance } from '@bitsocial/pubsub-voting';
import type { CriteriaDocument, VoteEntry } from '../directories/voting.ts';
import { ethereum } from '../src/lib/network.ts';
import type { Connections } from '../src/lib/network.ts';
import { askAway } from '../profiles/away.ts';
import { isProfile, toProfile } from '../profiles/profile.ts';
import type { Profile } from '../profiles/profile.ts';
import type { Asked, Message } from '../src/bridge.ts';
import type { Writer } from '../talk/key.ts';
import { MAX_LETTERS, MAX_MESSAGES, messagesIn, oneLine, sourceIn, topicsIn } from '../talk/messages.ts';
import type { Comment } from '../talk/messages.ts';
import { isKey, isName } from './address.ts';
import { fitOf, writingIn } from './fit.ts';
import type { Fit, Settings } from './fit.ts';
import { POST, readPost } from './post.ts';
import type { Post as Announced } from './post.ts';
import { VotingNode } from './voting-node.ts';

export { isKey, isName };

// `content` is what its author last made of it, at `edited`. A post keeps its votes and its replies through that.
export type Posted = { cid: string; author: string; alias?: string; timestamp: number; content: string; edited?: number; votes?: number; replies?: number };
// `writing` is what somebody should know before they write a message here.
export type Community = {
  key: string;
  title: string;
  description?: string;
  flairs?: string[];
  requireFlair?: boolean;
  // Whether somebody can vote for a post here.
  voting?: boolean;
  posts: Posted[];
  complete: boolean;
  fit: Fit;
  messages: Message[];
  topics?: Message[];
  writing: string[];
};
export type Standing = 'posted' | 'removed';
// A post, or a reply when it has a `parent`. `thread` is the post that the reply belongs to.
export type Post = { title?: string; text: string; link?: string; flairs?: { text: string }[]; parent?: string; thread?: string };
// A community may ask something before it takes a post. `waiting` is for a moderator who looks at it first.
export type Step = { asked: Asked[] } | { cid: string; author: string; timestamp: number; waiting: boolean } | { refused: string };

type Client = Awaited<ReturnType<typeof PKC>>;
type Publication = Awaited<ReturnType<Client['createComment']>> | Awaited<ReturnType<Client['createCommentEdit']>> | Awaited<ReturnType<Client['createVote']>>;
type Verdict = { challengeSuccess: boolean; reason?: string; challengeErrors?: Record<string, string> };
type Events = {
  on: ((event: 'challenge', listener: (asked: { challenges: Record<string, { type: string; challenge: string }> }) => void) => unknown) &
    ((event: 'challengeverification', listener: (verdict: Verdict) => void) => unknown) &
    ((event: 'publishingstatechange', listener: (state: string) => void) => unknown) &
    ((event: 'error', listener: (error: Error) => void) => unknown);
  publishChallengeAnswers: (answers: { challengeAnswers: Record<string, string> }) => Promise<unknown>;
};
type Sending = { publication: Publication; names: string[]; tell: (step: Step) => void; fail: (error: Error) => void };
// The part of a community and of a post that is used here. Each has its own types for the same events.
type Updating = { updatedAt?: number; update: () => Promise<unknown>; stop: () => Promise<unknown> };
type Listener = { on: (event: 'update' | 'error', listener: () => void) => unknown };
const LIMIT = 45_000;
// Finding a community that takes posts can need a few tries.
const PATIENCE = 120_000;
const MAX_PAGES = 12;
// A node first answers with the copy it has. A newer one takes about a second.
const FRESH = 2500;
const quiet = () => {};
function listIn(content: string | undefined): Announced | undefined {
  try {
    return content?.includes(`"${POST}"`) ? readPost(content) : undefined;
  } catch {
    return undefined;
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
  private voting: VotingNode | undefined;
  private sending: Sending | undefined;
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
  // The reader's own, on a node that keeps it for them. That takes a connection of its own.
  away = askAway;
  // Every post here that announces a list or is about a book. Newest first when the community keeps that order.
  async community(address: string): Promise<Community> {
    const { key, community } = await this.load(address);
    try {
      const { pages, pageCids, getPage } = community.posts;
      const fetchPage = (cid: string) => within(getPage.call(community.posts, { cid }));
      const newest = (pageCids as Record<string, string | undefined>).new;
      let page = newest ? await fetchPage(newest) : Object.values(pages)[0];
      const found: Posted[] = [];
      const messages: Message[] = [];
      const topics: Message[] = [];
      // What people say about the lists doesn't take the place of other discussions.
      const sources: Message[] = [];
      let letters = 0;
      let topicLetters = 0;
      let sourceLetters = 0;
      let seen = 0;
      let total = 0;
      for (; page && seen < MAX_PAGES; seen++) {
        for (const post of page.comments) {
          const { cid, content, timestamp, author, removed, deleted, edit, upvoteCount, replyCount } = post;
          if (removed || deleted) continue;
          total++;
          const list = listIn(content);
          if (list && content) {
            const edited = edit?.content ? edit.timestamp : undefined;
            const alias = oneLine(author.displayName, 60);
            found.push({
              cid,
              author: author.publicKey,
              ...(alias && { alias }),
              timestamp,
              content,
              votes: upvoteCount ?? 0,
              replies: replyCount ?? 0,
              ...(edited && { edited }),
            });
          }
          if (messages.length < MAX_MESSAGES && letters < MAX_LETTERS)
            for (const message of messagesIn(post as Comment, key)) {
              messages.push(message);
              letters += message.text.length + message.title.length;
            }
          if (list && sources.length < MAX_MESSAGES && sourceLetters < MAX_LETTERS)
            for (const message of sourceIn(post as Comment, key, list)) {
              sources.push(message);
              sourceLetters += message.text.length + message.title.length;
            }
          if (!list && topics.length < MAX_MESSAGES && topicLetters < MAX_LETTERS)
            for (const topic of topicsIn(post as Comment, key)) {
              topics.push(topic);
              topicLetters += topic.text.length + topic.title.length;
            }
        }
        page = page.nextCid ? await fetchPage(page.nextCid) : undefined;
      }
      const fit = fitOf(community as Settings, total, found.length);
      const meta = community as {
        description?: string;
        features?: { postFlairs?: boolean; requirePostFlairs?: boolean; noUpvotes?: boolean; noPostUpvotes?: boolean };
        flairs?: { post?: { text?: string }[] };
      };
      const flairs =
        meta.features?.postFlairs && Array.isArray(meta.flairs?.post)
          ? [
              ...new Set(
                meta.flairs.post
                  .map((f) =>
                    String(f?.text ?? '')
                      .trim()
                      .slice(0, 40),
                  )
                  .filter(Boolean),
              ),
            ].slice(0, 24)
          : [];
      return {
        key,
        title: String(community.title ?? '').slice(0, 100),
        description: typeof meta.description === 'string' ? meta.description.trim().slice(0, 600) : '',
        flairs,
        requireFlair: meta.features?.requirePostFlairs === true && flairs.length > 0,
        voting: !meta.features?.noUpvotes && !meta.features?.noPostUpvotes,
        posts: found,
        complete: !page,
        fit,
        messages,
        topics: [...topics, ...sources],
        writing: writingIn(community as Settings),
      };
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

  // Each of these takes one step, and the next one is only taken after that. `about` is the post that is voted for or changed.
  private send(publication: Publication, about?: string): Promise<Step> {
    const events = publication as unknown as Events;
    let problem: Error | undefined;
    const sending: Sending = { publication, names: [], tell: quiet, fail: quiet };
    this.sending = sending;
    events.on('error', (error) => {
      problem = error;
    });
    events.on('challenge', ({ challenges }) => {
      sending.names = Object.keys(challenges);
      sending.tell({ asked: sending.names.map((name) => ({ type: challenges[name].type, text: challenges[name].challenge })) });
    });
    events.on('challengeverification', ({ challengeSuccess, reason, challengeErrors }) => {
      if (!challengeSuccess) return sending.tell({ refused: [reason, ...Object.values(challengeErrors ?? {})].filter(Boolean).join(' ').slice(0, 500) });
      const {
        cid = '',
        timestamp,
        author,
        pendingApproval,
      } = publication as { cid?: string; timestamp: number; author: { publicKey: string }; pendingApproval?: boolean };
      return sending.tell({ cid: about ?? cid, timestamp, author: author.publicKey, waiting: pendingApproval === true });
    });
    // A refusal ends in the same state, a moment before or after the verdict that explains it.
    events.on('publishingstatechange', (state) => {
      if (state === 'failed') setTimeout(() => sending.fail(problem ?? Error('timeout')), 1000);
    });
    return this.step(() => publication.publish());
  }
  private async step(take: () => Promise<unknown>): Promise<Step> {
    const { sending } = this;
    if (!sending) throw Error('stopped');
    try {
      const step = await within(
        new Promise<Step>((resolve, reject) => {
          Object.assign(sending, { tell: resolve, fail: reject });
          take().catch(reject);
        }),
        PATIENCE,
      );
      if (!('asked' in step)) await this.giveUp();
      return step;
    } catch (error) {
      await this.giveUp();
      throw error;
    }
  }
  private async signer(client: Client, { privateKey }: Pick<Writer, 'privateKey'>) {
    return client.createSigner({ type: 'ed25519', privateKey });
  }
  async say(communityPublicKey: string, { title, text, link, flairs, parent, thread }: Post, by: Pick<Writer, 'name' | 'privateKey'>): Promise<Step> {
    const client = await within(this.open());
    return this.send(
      await client.createComment({
        signer: await this.signer(client, by),
        ...(by.name && { author: { displayName: by.name } }),
        communityPublicKey,
        content: text,
        ...(title && { title }),
        ...(link && { link }),
        ...(flairs?.length && { flairs }),
        ...(parent && { parentCid: parent, postCid: thread }),
      }),
    );
  }
  async takeBack(communityPublicKey: string, commentCid: string, by: Pick<Writer, 'privateKey'>): Promise<Step> {
    const client = await within(this.open());
    return this.send(await client.createCommentEdit({ signer: await this.signer(client, by), communityPublicKey, commentCid, deleted: true }), commentCid);
  }
  // Another text for a post of one's own. It keeps its address, its votes and its replies.
  async revise(communityPublicKey: string, commentCid: string, content: string, by: Pick<Writer, 'privateKey'>): Promise<Step> {
    const client = await within(this.open());
    return this.send(await client.createCommentEdit({ signer: await this.signer(client, by), communityPublicKey, commentCid, content }), commentCid);
  }
  // A vote for a post, or taking that vote back.
  async vote(communityPublicKey: string, commentCid: string, on: boolean, by: Pick<Writer, 'privateKey'>): Promise<Step> {
    const client = await within(this.open());
    return this.send(await client.createVote({ signer: await this.signer(client, by), communityPublicKey, commentCid, vote: on ? 1 : 0 }), commentCid);
  }
  answer(answers: string[]): Promise<Step> {
    const { publication, names = [] } = this.sending ?? {};
    const challengeAnswers = Object.fromEntries(names.map((name, i) => [name, answers[i] ?? '']));
    return this.step(async () => (publication as unknown as Events).publishChallengeAnswers({ challengeAnswers }));
  }
  async giveUp(): Promise<void> {
    const { sending } = this;
    this.sending = undefined;
    await sending?.publication.stop().catch(quiet);
  }

  private async votingNode(): Promise<VotingNode> {
    if (this.voting) return this.voting;
    const client = await within(this.open());
    const libp2pClients = (client.clients as { libp2pJsClients?: Record<string, { heliaNode?: HeliaInstance }> }).libp2pJsClients;
    const helia = libp2pClients ? Object.values(libp2pClients)[0]?.heliaNode : undefined;
    if (!helia) throw Error('Live pubsub voting requires a libp2p/Helia node (unset custom RPC node to use built-in Helia).');
    this.voting = new VotingNode(helia);
    return this.voting;
  }

  async voteSync(criteria: CriteriaDocument, rpcUrl: string) {
    return (await this.votingNode()).syncContest(criteria, rpcUrl);
  }
  async voteEligibility(criteria: CriteriaDocument, rpcUrl: string, wallet: string) {
    return (await this.votingNode()).checkEligibility(criteria, rpcUrl, wallet);
  }
  async votePrepare(criteria: CriteriaDocument, rpcUrl: string, votes: VoteEntry[]) {
    return (await this.votingNode()).prepareBallot(criteria, rpcUrl, votes);
  }
  async votePublish(criteria: CriteriaDocument, rpcUrl: string, payload: { voter: string; votes: VoteEntry[]; blockNumber: number; signature: string }) {
    return (await this.votingNode()).publishBallot(criteria, rpcUrl, payload);
  }

  async resolve(address: string): Promise<string> {
    const typed = address.trim();
    const named = typed.toLowerCase();
    if (isKey(typed)) return typed;
    if (isName(named)) return keyOf(named);
    throw Error('address');
  }
  async close(): Promise<void> {
    await this.giveUp();
    await this.voting?.close();
    this.voting = undefined;
    const client = await this.client?.catch(() => undefined);
    this.client = undefined;
    if (client) await within(client.destroy(), 4000).catch(quiet);
  }
}
export const asking = [
  'community',
  'profile',
  'away',
  'standing',
  'text',
  'say',
  'takeBack',
  'revise',
  'vote',
  'answer',
  'giveUp',
  'resolve',
  'voteSync',
  'voteEligibility',
  'votePrepare',
  'votePublish',
] as const;
export type Asking = Pick<Network, (typeof asking)[number]>;
