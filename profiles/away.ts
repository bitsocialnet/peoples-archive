// The reader's own profile, on a node that somebody else runs, or on their own server.
//
// The node keeps the profile and signs its versions with a key of its own. The owner's
// key stays on their device. It signs one record, which says that this node has the profile.
// Whoever has the owner's key can sign a newer one, so the profile can always move.
import PKC, { createAnchorIpnsRecord } from '@pkcprotocol/pkc-js';
import { fullUntil, isProfile, rules, said, toProfile } from './profile.ts';
import type { About, Community, Profile } from './profile.ts';

// `new` is for a key that was only just made, which can't have a profile yet. `open` makes one only if there
// is none anywhere, and `move` also if there is. The others only do something if that node has it.
export type Errand = 'read' | 'new' | 'open' | 'move' | 'edit' | 'delete';
// `elsewhere` is when another node has the profile. With `retryAt`, the node makes no more free ones before then.
export type Answered = Profile | 'none' | 'elsewhere' | { retryAt: number };

type Client = Awaited<ReturnType<typeof PKC>>;
type Hosted = Community & {
  on: (event: 'update' | 'error', listener: () => void) => unknown;
  anchor?: { publicKey: string };
  signer: { address: string };
  started: boolean;
  anchorRecordSequence?: string;
  start: () => Promise<unknown>;
  update: () => Promise<unknown>;
  edit: (changes: object) => Promise<unknown>;
  delete: () => Promise<unknown>;
  prepareAnchorPublish: () => Promise<{ hasPersistedAnchorRecord: boolean }>;
  publishAnchorRecord: (record: Uint8Array) => Promise<unknown>;
};
const LIMIT = 90_000;
// How long the node may take to answer at all.
const REACH = 15_000;
const quiet = () => {};
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// A node says it in one of these ways when it has never heard of a profile for this key.
function isUnheard(error: unknown): boolean {
  const { code, data } = (error ?? {}) as { code?: unknown; data?: { nodeError?: unknown; reason?: unknown } };
  const unknown = 'ERR_UNABLE_TO_DETERMINE_ANCHOR_SEQUENCE';
  return code === unknown || data?.nodeError === unknown || data?.reason === 'No anchor record has been published for this community; sign sequence 0';
}

async function run(client: Client, privateKey: string, errand: Errand, about: About, late: () => boolean): Promise<Answered> {
  const signer = await client.createSigner({ type: 'ed25519', privateKey });
  const key = signer.address;
  const there = await client.createCommunity({ publicKey: key });
  const has = 'publishAnchorRecord' in there;
  if (!has && !['new', 'open', 'move'].includes(errand)) return 'none';
  const community = (has ? there : await client.createCommunity({ anchor: { publicKey: key }, ...said(about), ...rules(key, true) })) as unknown as Hosted;
  community.on('error', quiet);
  if (community.anchor?.publicKey !== key || !isProfile(community)) throw Error('other');
  if (errand === 'delete') {
    await community.delete();
    return 'none';
  }

  // The highest number counts. The time is always higher than what came before it.
  let sequence = errand === 'move' ? Math.floor(Date.now() / 1000) : !has && errand === 'new' ? 0 : undefined;
  if (sequence === undefined && community.anchorRecordSequence === undefined)
    try {
      const { hasPersistedAnchorRecord } = await community.prepareAnchorPublish();
      // Another node has it. Taking it over is up to its owner.
      if (!hasPersistedAnchorRecord) {
        await community.delete().catch(quiet);
        return 'elsewhere';
      }
    } catch (error) {
      if (!isUnheard(error)) throw error;
      sequence = 0;
    }
  if (sequence !== undefined)
    await community.publishAnchorRecord(await createAnchorIpnsRecord({ anchorSigner: signer, minterIpnsName: community.signer.address, sequence }));

  if (errand === 'edit') await community.edit(said(about));
  // It goes on running after this app has closed the connection.
  await (community.started ? community.update() : community.start());
  const isDone = () => {
    if (!community.updatedAt) return false;
    const now = toProfile(community);
    return errand !== 'edit' || (now.name === about.name && now.about === about.about && now.picture === about.picture);
  };
  while (!isDone()) {
    if (late()) throw Error('timeout');
    await pause(100);
  }
  return toProfile(community);
}

// `address` has a key in it that opens the node, so only one word about what went wrong, or a time, leaves this function:
// `refused` is when the node doesn't take that key, or no longer does.
export async function askAway(address: string, privateKey: string, errand: Errand, about: About): Promise<Answered> {
  let client: Client | undefined;
  const timers: ReturnType<typeof setTimeout>[] = [];
  let isLate = false;
  let isRefused = false;
  try {
    client = await PKC({
      pkcRpcClientsOptions: [address],
      httpRoutersOptions: [],
      ipfsGatewayUrls: [],
      nameResolvers: [],
      resolveAuthorNames: false,
      validatePages: true,
      noData: true,
    });
    const [node] = Object.values(client.clients.pkcRpcClients);
    const { promise: late, reject } = Promise.withResolvers<never>();
    const end = (why: string) => {
      isLate = true;
      reject(Error(why));
    };
    client.on('error', (error) => {
      isRefused ||= (error as { code?: unknown }).code === 'ERR_RPC_AUTH_REQUIRED';
      if (isRefused) end('refused');
    });
    timers.push(
      setTimeout(() => end('timeout'), LIMIT),
      setTimeout(() => node?.state !== 'connected' && end('timeout'), REACH),
    );
    return await Promise.race([run(client, privateKey, errand, about, () => isLate), late]);
  } catch (error) {
    const retryAt = fullUntil(error);
    if (retryAt) return { retryAt };
    throw Error(isRefused ? 'refused' : 'service');
  } finally {
    timers.forEach(clearTimeout);
    if (client) await Promise.race([client.destroy(), pause(4000)]).catch(quiet);
  }
}
