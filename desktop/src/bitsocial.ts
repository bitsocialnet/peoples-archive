import { validateCid } from '../../protocol/records.ts';
import type { Message } from '../../src/bridge.ts';
import { MAX_INDEXERS, latest, readHead, validateDirectory, withSnapshot } from './catalogue.ts';
import type { Index } from './catalogue.ts';
import { cites, readTalk, thread } from './talk.ts';
import type { Post, Thread } from './talk.ts';

export type Connection = { rpc: string; directory: string };
type Page = { comments: Post[]; nextCid?: string };
type Community = { title?: string; updatedAt?: number; posts?: { pages?: Record<string, Page | undefined>; pageCids?: Record<string, string | undefined> } };
type Notice = { subscription: number; event: string; result: { community: Community } };
type Reply = { jsonrpc?: string; id?: number; error?: unknown; result?: unknown; method?: string; params?: Notice };
type Call = <T>(method: string, arg: object, ms?: number) => Promise<T>;
export type Discovery = { title: string; rejected: number; limited: boolean; indexes: Index[]; talk: Message[] };

export function connection({ rpc, directory }: { rpc?: unknown; directory?: unknown }): Connection {
  // A local, authenticated PKC node is the only service the reader calls.
  const match = typeof rpc === 'string' && rpc.match(/^ws:\/\/127\.0\.0\.1:([1-9][0-9]{0,4})\/[a-zA-Z0-9_-]{16,256}$/);
  if (typeof rpc !== 'string' || !match || +match[1] > 65535) throw Error('Expected authenticated local PKC RPC');
  return { rpc, directory: validateDirectory(directory) };
}

function deadline<T>(ms: number) {
  const { promise, resolve, reject } = Promise.withResolvers<T>();
  const timer = setTimeout(() => reject(Error('Local read timed out')), ms);
  return {
    promise,
    resolve: (value: T) => {
      clearTimeout(timer);
      resolve(value);
    },
    reject: (error: Error) => {
      clearTimeout(timer);
      reject(error);
    },
  };
}

// A single, read-only pkc-js JSON-RPC session. An update can arrive before
// the subscribe result. Buffer the first usable update until its id is known.
async function session<T>({ rpc, directory }: Connection, signal: AbortSignal | undefined, read: (call: Call, community: Community) => Promise<T>): Promise<T> {
  signal?.throwIfAborted();
  const socket = new WebSocket(rpc);
  const opened = deadline<void>(5000);
  const pending = new Map<number, ReturnType<typeof deadline<unknown>>>();
  let subscription = 0;
  let update: Notice | undefined;
  let first: ReturnType<typeof deadline<Community>> | undefined;
  let id = 0;
  const fail = () => {
    const problem = Error('Bitsocial connection interrupted');
    opened.reject(problem);
    first?.reject(problem);
    for (const entry of pending.values()) entry.reject(problem);
    socket.close();
  };
  signal?.addEventListener('abort', fail, { once: true });
  socket.onopen = () => opened.resolve();
  socket.onclose = socket.onerror = fail;
  socket.onmessage = ({ data }) => {
    if (typeof data !== 'string' || data.length > 4 * 1024 * 1024) return fail();
    let msg: Reply;
    try {
      msg = JSON.parse(data) as Reply;
    } catch {
      return fail();
    }
    if (msg?.jsonrpc !== '2.0') return fail();
    const entry = msg.id === undefined ? undefined : pending.get(msg.id);
    if (entry) {
      if (msg.error) entry.reject(Error('PKC read failed'));
      else entry.resolve(msg.result);
    }
    const p = msg.params;
    if (msg.method === 'communityUpdateNotification' && p?.event === 'update' && p.result?.community?.updatedAt) {
      update = p;
      if (subscription && subscription === p.subscription) first?.resolve(p.result.community);
    }
  };
  async function call<R>(method: string, arg: object, ms = 6000): Promise<R> {
    if (socket.readyState !== WebSocket.OPEN || signal?.aborted) throw Error('No local connection');
    const serial = ++id;
    const entry = deadline<unknown>(ms);
    pending.set(serial, entry);
    try {
      socket.send(JSON.stringify({ jsonrpc: '2.0', id: serial, method, params: [arg] }));
      return (await entry.promise) as R;
    } finally {
      pending.delete(serial);
    }
  }
  try {
    await opened.promise;
    ({ subscriptionId: subscription } = await call<{ subscriptionId: number }>('communityUpdateSubscribe', { publicKey: directory }));
    if (!Number.isSafeInteger(subscription) || subscription <= 0) throw Error('Invalid PKC subscription');
    first = deadline<Community>(14000);
    if (update?.subscription === subscription) first.resolve(update.result.community);
    const community = await first.promise;
    return await read(call, community);
  } finally {
    signal?.removeEventListener('abort', fail);
    if (subscription && !signal?.aborted) await call('unsubscribe', { subscriptionId: subscription }, 900).catch(() => {});
    socket.close();
  }
}

async function posts(call: Call, community: Community, directory: string) {
  const { pages = {}, pageCids = {} } = community.posts ?? {};
  let page = pages.new ?? pages.hot ?? Object.values(pages)[0];
  const load = async (cid: string, limit: number) =>
    (
      await call<{ page: Page }>('getCommunityPage', {
        cid: validateCid(cid),
        communityPublicKey: directory,
        type: 'posts',
        pageMaxSize: limit,
      })
    ).page;
  if (!page || (page.nextCid && !pages.new && pageCids.new)) {
    const cid = pageCids.new ?? Object.values(pageCids)[0];
    if (cid) page = await load(cid, 1024 * 1024);
  }
  const found: { post: string; raw: string }[] = [];
  const talk: Thread[] = [];
  let limited = false;
  for (let n = 0; page; n++) {
    for (const { comment, commentUpdate: u } of page.comments) {
      if (u.removed || u.deleted || u.pendingApproval || u.edit || comment.depth !== 0) continue;
      if (found.length >= 96) {
        limited = true;
        break;
      }
      if (typeof comment.content === 'string' && comment.content.includes('peoples-archive/index/1')) found.push({ post: u.cid, raw: JSON.stringify(comment) });
      else if (cites({ comment, commentUpdate: u })) talk.push(thread({ comment, commentUpdate: u }));
    }
    if (!page.nextCid) break;
    if (limited || n === 2) {
      limited = true;
      break;
    }
    page = await load(page.nextCid, 2 * 1024 * 1024);
  }
  return { found, talk, limited };
}

type Options = { signal?: AbortSignal; onProgress?: (result: Discovery) => void; timeout?: number };
export async function discover(options: { rpc?: unknown; directory?: unknown }, { signal, onProgress = () => {}, timeout = 4000 }: Options = {}): Promise<Discovery> {
  const config = connection(options);
  return session(config, signal, async (call, community) => {
    const { found, talk, limited } = await posts(call, community, config.directory);
    const checked = await Promise.allSettled(found.map((record) => readHead(config.directory, record)));
    const indexes = latest(checked.filter((r) => r.status === 'fulfilled').map((r) => r.value));
    const selected = indexes.slice(0, MAX_INDEXERS);
    const result: Discovery = {
      title: String(community.title ?? 'Bitsocial').slice(0, 80),
      rejected: checked.filter((r) => r.status === 'rejected').length,
      limited: limited || selected.length < indexes.length,
      indexes: selected,
      talk: await readTalk(config.directory, talk),
    };
    onProgress(result);
    await Promise.all(
      selected.map(async (index, i) => {
        if (index.status) return;
        let snapshot: string | undefined;
        try {
          snapshot = (await call<{ content: string }>('fetchCid', { cid: index.head.cid }, timeout)).content;
          selected[i] = await withSnapshot(index, snapshot);
        } catch {
          selected[i] = { ...index, status: snapshot === undefined ? 'unavailable' : 'invalid' };
        }
        signal?.throwIfAborted();
        onProgress(result);
      }),
    );
    signal?.throwIfAborted();
    return result;
  });
}
