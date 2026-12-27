// Posts a list to a community, or takes a post back. Only the indexer tool uses
// this. The apps never publish anything.
import PKC from '@pkcprotocol/pkc-js';
import type { Connections } from '../src/lib/network.ts';
import { within } from './network.ts';

export type Key = { privateKey: string; author: string };
type Challenge = { type: string; challenge: string };
export type Answering = (challenges: Challenge[]) => Promise<string[]>;
type Client = Awaited<ReturnType<typeof PKC>>;
type Publication = Awaited<ReturnType<Client['createComment']>> | Awaited<ReturnType<Client['createCommentEdit']>>;
type Verdict = { challengeSuccess: boolean; reason?: string; challengeErrors?: Record<string, string> };
type Events = {
  on: ((event: 'challenge', listener: (asked: { challenges: Record<string, Challenge> }) => void) => unknown) &
    ((event: 'challengeverification', listener: (verdict: Verdict) => void) => unknown) &
    ((event: 'error', listener: (error: Error) => void) => unknown);
};
const MINUTES = 60_000;

// A key needs no network and no account. Whoever has it can post as this indexer.
export async function newKey(): Promise<Key> {
  const client = await PKC({
    noData: true,
    ipfsGatewayUrls: [],
    kuboRpcClientsOptions: [],
    pubsubKuboRpcClientsOptions: [],
    httpRoutersOptions: [],
    nameResolvers: [],
    resolveAuthorNames: false,
  });
  try {
    const signer = await client.createSigner();
    return { privateKey: signer.privateKey, author: signer.address };
  } finally {
    await client.destroy();
  }
}

export class Publisher {
  private readonly client: Client;
  private readonly key: Key;
  private constructor(client: Client, key: Key) {
    this.client = client;
    this.key = key;
  }
  static async open({ node, routers }: Pick<Connections, 'node' | 'routers'>, key: Key): Promise<Publisher> {
    const client = await PKC({
      ...(node
        ? { pkcRpcClientsOptions: [node], httpRoutersOptions: [] }
        : { libp2pJsClientsOptions: [{ key: 'publisher' }], httpRoutersOptions: routers, kuboRpcClientsOptions: [], pubsubKuboRpcClientsOptions: [] }),
      ipfsGatewayUrls: [],
      nameResolvers: [],
      resolveAuthorNames: false,
      noData: true,
    });
    client.on('error', () => {});
    return new Publisher(client, key);
  }

  private async send(publication: Publication, answer: Answering): Promise<void> {
    const events = publication as unknown as Events & { publishChallengeAnswers: (answers: { challengeAnswers: Record<string, string> }) => Promise<unknown> };
    let problem: Error | undefined;
    events.on('error', (error) => {
      problem = error;
    });
    try {
      const verdict = await new Promise<Verdict>((resolve, reject) => {
        events.on('challengeverification', resolve);
        events.on('challenge', ({ challenges }) => {
          const names = Object.keys(challenges);
          void answer(names.map((name) => challenges[name]))
            .then((answers) => events.publishChallengeAnswers({ challengeAnswers: Object.fromEntries(names.map((name, i) => [name, answers[i]])) }))
            .catch(reject);
        });
        within(publication.publish(), 2 * MINUTES).catch((error: unknown) => reject(problem ?? error));
        // Someone may have to solve something first, so this waits for longer.
        setTimeout(() => reject(problem ?? Error('timeout')), 6 * MINUTES).unref();
      });
      if (!verdict.challengeSuccess)
        throw Error('The community refused it: ' + ([verdict.reason, ...Object.values(verdict.challengeErrors ?? {})].filter(Boolean).join(' ') || 'no reason given'));
    } finally {
      await publication.stop().catch(() => {});
    }
  }
  private signer = () => this.client.createSigner({ type: 'ed25519', privateKey: this.key.privateKey });

  async post(communityPublicKey: string, title: string, content: string, answer: Answering): Promise<string> {
    const comment = await this.client.createComment({ signer: await this.signer(), communityPublicKey, title, content });
    await this.send(comment, answer);
    return comment.cid ?? '';
  }
  async takeBack(communityPublicKey: string, commentCid: string, answer: Answering): Promise<void> {
    await this.send(
      await this.client.createCommentEdit({ signer: await this.signer(), communityPublicKey, commentCid, deleted: true, reason: 'Taken back by its publisher' }),
      answer,
    );
  }
  close = (): Promise<void> => within(this.client.destroy(), 4000).catch(() => {});
}
