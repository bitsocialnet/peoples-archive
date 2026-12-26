import { validateCid } from '../../../modelswarm/src/lib/discussion-client-protocol.ts';
import { MAX_INDEXERS, latest, readHead, validateDirectory, withSnapshot } from './catalogue.mjs';
import { cites, readTalk, thread } from './talk.mjs';

export function connection({ rpc, directory }) {
  // A local, authenticated PKC node is the only service the reader calls.
  const match =
    typeof rpc === 'string' && rpc.match(/^ws:\/\/127\.0\.0\.1:([1-9][0-9]{0,4})\/[a-zA-Z0-9_-]{16,256}$/);
  if (!match || +match[1] > 65535) throw Error('Expected authenticated local PKC RPC');
  return { rpc, directory: validateDirectory(directory) };
}

function deadline(ms) {
  let timer;
  const { promise, resolve, reject } = Promise.withResolvers();
  const finish = (f) => (v) => {
    clearTimeout(timer);
    f(v);
  };
  timer = setTimeout(() => reject(Error('Local read timed out')), ms);
  return { promise, resolve: finish(resolve), reject: finish(reject) };
}

// A single, read-only pkc-js JSON-RPC session. An update can arrive before
// the subscribe result. Buffer the first usable update until its id is known.
async function session({ rpc, directory }, signal, read) {
  signal?.throwIfAborted();
  const socket = new WebSocket(rpc);
  const opened = deadline(5000);
  const pending = new Map();
  let subscription,
    update,
    first,
    id = 0;
  const fail = () => {
    const problem = Error('Bitsocial connection interrupted');
    opened.reject(problem);
    first?.reject(problem);
    for (const entry of pending.values()) entry.reject(problem);
    socket.close();
  };
  signal?.addEventListener('abort', fail, { once: true });
  socket.onopen = opened.resolve;
  socket.onclose = socket.onerror = fail;
  socket.onmessage = ({ data }) => {
    if (typeof data !== 'string' || data.length > 4 * 1024 * 1024) return fail();
    let msg;
    try {
      msg = JSON.parse(data);
    } catch {
      return fail();
    }
    if (msg?.jsonrpc !== '2.0') return fail();
    const entry = pending.get(msg.id);
    if (entry) {
      if (msg.error) entry.reject(Error('PKC read failed'));
      else entry.resolve(msg.result);
    }
    const p = msg.params;
    if (
      msg.method === 'communityUpdateNotification' &&
      p?.event === 'update' &&
      p.result?.community?.updatedAt
    ) {
      update = p;
      if (subscription && subscription === p.subscription) first?.resolve(p.result.community);
    }
  };
  async function call(method, arg, ms = 6000) {
    if (socket.readyState !== WebSocket.OPEN || signal?.aborted) throw Error('No local connection');
    const serial = ++id;
    const entry = deadline(ms);
    pending.set(serial, entry);
    try {
      socket.send(JSON.stringify({ jsonrpc: '2.0', id: serial, method, params: [arg] }));
      return await entry.promise;
    } finally {
      pending.delete(serial);
    }
  }
  try {
    await opened.promise;
    ({ subscriptionId: subscription } = await call('communityUpdateSubscribe', { publicKey: directory }));
    if (!Number.isSafeInteger(subscription) || subscription <= 0) throw Error('Invalid PKC subscription');
    first = deadline(14000);
    if (update?.subscription === subscription) first.resolve(update.result.community);
    const community = await first.promise;
    return await read(call, community);
  } finally {
    signal?.removeEventListener('abort', fail);
    if (subscription && !signal?.aborted)
      await call('unsubscribe', { subscriptionId: subscription }, 900).catch(() => {});
    socket.close();
  }
}

async function posts(call, community, directory) {
  const { pages = {}, pageCids = {} } = community.posts ?? {};
  let page = pages.new ?? pages.hot ?? Object.values(pages)[0];
  const load = async (cid, limit) =>
    (
      await call('getCommunityPage', {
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
  const found = [];
  const talk = [];
  let limited = false;
  for (let n = 0; page; n++) {
    for (const { comment, commentUpdate: u } of page.comments) {
      if (u.removed || u.deleted || u.pendingApproval || u.edit || comment.depth !== 0) continue;
      if (found.length >= 96) {
        limited = true;
        break;
      }
      if (typeof comment.content === 'string' && comment.content.includes('peoples-archive/index/1'))
        found.push({ post: u.cid, raw: JSON.stringify(comment) });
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

export async function discover(options, { signal, onProgress = () => {}, timeout = 4000 } = {}) {
  const config = connection(options);
  return session(config, signal, async (call, community) => {
    const { found, talk, limited } = await posts(call, community, config.directory);
    const checked = await Promise.allSettled(found.map((record) => readHead(config.directory, record)));
    const indexes = latest(checked.filter((r) => r.status === 'fulfilled').map((r) => r.value));
    const selected = indexes.slice(0, MAX_INDEXERS);
    const result = {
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
        let snapshot;
        try {
          snapshot = (await call('fetchCid', { cid: index.head.cid }, timeout)).content;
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
