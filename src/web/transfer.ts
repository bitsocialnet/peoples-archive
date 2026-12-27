// Gets the plain text of one book into the browser, and shares it with others.
//
//   readers    over WebRTC: other browsers, and the Mac app
//   archive    https://archive.org, when readers do not have it
//
// Both are checked against the torrent ID in the catalogue, as in the Mac app.
// The Mac app checks piece by piece. A page may not read the files next to the
// text, which the first and last piece also hold, so it checks the finished
// text against the file's own SHA-1. The torrent lists that too.
import type WebTorrent from 'webtorrent/dist/webtorrent.min.js';
import type { PieceStore, Swarm } from 'webtorrent/dist/webtorrent.min.js';
import { toHex } from '../../catalogue/format.ts';
import type { Book } from '../../catalogue/format.ts';
import type { SavedFile } from '../bridge.ts';
import { addressServer } from '../lib/network.ts';
import { MAX_TORRENT, bare, fileOf, isShared, piecesOf, readTorrent, sha1 } from '../lib/torrent.ts';
import type { Bytes, Span, Torrent, TorrentFile } from '../lib/torrent.ts';
import { Exchange } from './exchange.ts';
import type { Holder } from './exchange.ts';

const HEAD_START = 3000; // Readers get this long before the archive is asked.
const GRACE = 25_000; // Without a new byte from readers, once the archive has failed.
const PATIENCE = 30_000; // Without a new byte from the archive.

type Named = Pick<Book, 'id' | 'btih'>;
export type Report = (news: { event: string; bytes?: number; done?: number; total?: number; readers?: number; uploaded?: number }) => void;
// `ends` are the pieces that also hold bytes of neighbouring files, if a reader
// had them. The Mac app can only take whole pieces, so they are worth passing on.
export type Contents = { text: Bytes; torrent: Bytes; ends: Map<number, Bytes> };

const stun = import.meta.env.VITE_STUN ?? addressServer;

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      reject(Error('cancelled'));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', stop);
      resolve();
    }, ms);
    if (signal.aborted) stop();
    else signal.addEventListener('abort', stop, { once: true });
  });
const messageOf = (error: unknown) => (error instanceof Error ? error.message : 'worker');

// `cors` lets a page read any file, but slowly. `download` is much quicker, for
// the few kinds of file that it lets a page read. Plain text is one.
const address = (way: 'cors' | 'download', id: string, path: string) =>
  `https://archive.org/${way}/` + [id, ...path.split('/')].map((part) => encodeURIComponent(part)).join('/');
// Hands on each block as it arrives, until `take` has enough.
async function stream(url: string, signal: AbortSignal, take: (block: Bytes) => boolean): Promise<void> {
  const own = new AbortController();
  const patience = () => setTimeout(() => own.abort(), PATIENCE);
  let timer = patience();
  try {
    const response = await fetch(url, { signal: AbortSignal.any([signal, own.signal]), credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!response.ok || !response.body) throw Error(response.status === 403 || response.status === 404 ? 'gone' : 'network');
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done || !take(value)) return;
      clearTimeout(timer);
      timer = patience();
    }
  } catch (error) {
    if (signal.aborted) throw Error('cancelled', { cause: error });
    throw ['gone', 'changed'].includes(messageOf(error)) ? error : Error('network', { cause: error });
  } finally {
    clearTimeout(timer);
    own.abort();
  }
}
async function whole(url: string, length: number, signal: AbortSignal, onProgress: (done: number) => void): Promise<Bytes> {
  const data = new Uint8Array(length);
  let at = 0;
  await stream(url, signal, (block) => {
    if (at + block.length > length) throw Error('changed');
    data.set(block, at);
    at += block.length;
    onProgress(at);
    return at < length;
  });
  if (at < length) throw Error('changed');
  return data;
}
async function archiveTorrent(book: Named, signal: AbortSignal): Promise<Torrent> {
  const blocks: Bytes[] = [];
  let size = 0;
  await stream(address('cors', book.id, book.id + '_archive.torrent'), signal, (block) => {
    blocks.push(block);
    size += block.length;
    return size <= MAX_TORRENT;
  });
  return readTorrent(new Uint8Array(await new Blob(blocks).arrayBuffer()), book);
}

// Pieces stay in memory. WebTorrent only stores the ones that match the torrent.
const storeFor = (have: Map<number, Bytes>) =>
  class implements PieceStore {
    put: PieceStore['put'] = (piece, data, done) => {
      have.set(piece, data.slice());
      queueMicrotask(() => done?.(null));
    };
    get: PieceStore['get'] = (piece, range, done) => {
      const answer = typeof range === 'function' ? range : done;
      const { offset = 0, length } = typeof range === 'object' ? range : {};
      const data = have.get(piece)?.subarray(offset, length === undefined ? undefined : offset + length);
      queueMicrotask(() => (data ? answer?.(null, data) : answer?.(Error('Missing piece'))));
    };
    close: PieceStore['close'] = (done) => queueMicrotask(() => done?.(null));
    destroy: PieceStore['destroy'] = this.close;
  };
// It loads the first time somebody gets or shares a book. Some browsers turn WebRTC off.
async function connect(trackers: string[]): Promise<WebTorrent | null> {
  if (!trackers.length || !('RTCPeerConnection' in window)) return null;
  const { default: Client } = await import('webtorrent/dist/webtorrent.min.js');
  return new Client({
    dht: false,
    lsd: false,
    utPex: false,
    webSeeds: false,
    natUpnp: false,
    natPmp: false,
    tracker: { rtcConfig: { iceServers: stun ? [{ urls: stun }] : [] } },
  });
}
function join(client: WebTorrent, trackers: string[], torrent: string | Bytes, have: Map<number, Bytes>, onError: () => void): Swarm {
  client.on('error', onError);
  const swarm = client.add(torrent, { announce: trackers, deselect: true, store: storeFor(have), storeCacheSlots: 0 });
  swarm.on('error', onError);
  return swarm;
}
async function until(ready: () => boolean, limit: number, signal: AbortSignal): Promise<boolean> {
  const expires = performance.now() + limit;
  while (!ready()) {
    if (performance.now() > expires) return false;
    await pause(60, signal);
  }
  return true;
}

async function checked(text: Bytes, file: TorrentFile): Promise<Bytes> {
  if (text.length !== file.bytes || (await sha1(text)) !== file.sha1) throw Error('changed');
  if (text.subarray(0, 4096).includes(0)) throw Error('integrity');
  return text;
}
// The part of the text that one piece holds.
const within = ({ start, end }: Span, { offset, bytes }: TorrentFile) => ({ from: Math.max(0, start - offset), to: Math.min(bytes, end - offset) });

export async function download(book: Named, trackers: string[], report: Report, signal: AbortSignal): Promise<{ file: SavedFile; contents: Contents }> {
  report({ event: 'connecting' });
  // Whoever is first ends the other attempt.
  const own = new AbortController();
  const both = AbortSignal.any([signal, own.signal]);
  const client = await connect(trackers).catch(() => null);
  const have = new Map<number, Bytes>();
  let broken = false;
  let problem = 'timeout';
  try {
    const listed = await archiveTorrent(book, both).catch((error: unknown) => {
      problem = messageOf(error);
      return undefined;
    });
    signal.throwIfAborted();
    if (!client && !listed) throw Error(problem);
    const swarm = client ? join(client, trackers, listed ? bare(listed) : book.btih, have, () => (broken = true)) : undefined;
    // Before anybody connects: the first reader may already be sending the file list.
    const exchange = swarm && new Exchange(swarm);
    // Without the archive, a reader who has the book also has its file list.
    if (!listed && !(await until(() => broken || !!swarm?.ready, GRACE, both))) throw Error(problem);
    const torrent = listed ?? (await readTorrent(swarm?.torrentFile ?? new Uint8Array(), book));
    const file = fileOf(torrent, book, 'text');
    if (!file.sha1) throw Error('integrity');
    const spans = piecesOf(torrent, file);

    const edges = spans.filter((span) => isShared(span, file));
    const fromPeers = () => (swarm?.downloaded ?? 0) + (exchange?.received ?? 0);

    let received = 0;
    let archiveFailed = false;
    const started = performance.now();
    let moved = started;
    const total = file.bytes;
    report({ event: 'found', bytes: total });
    const progress = () => report({ event: 'progress', done: Math.min(total, Math.max(received, fromPeers())), total, readers: swarm?.numPeers ?? 0 });

    const fromReaders = async () => {
      if (!swarm || !exchange) throw Error('timeout');
      await until(() => broken || swarm.ready, GRACE, both);
      if (!broken) swarm.select(spans[0].piece, spans[spans.length - 1].piece, 1);
      // What readers sent of the first and last piece, when nobody had those whole.
      const given = new Map<number, { data: Bytes; holder: Holder }>();
      let asking = false;
      let wrong = 0;
      const ask = async (span: Span, holder: Holder) => {
        asking = true;
        const data = await exchange.ask(holder, within(span, file), both).catch(() => undefined);
        if (data) given.set(span.piece, { data, holder });
        asking = false;
      };
      let before = 0;
      for (;;) {
        if (broken) throw Error('timeout');
        const now = fromPeers();
        if (now !== before) moved = performance.now();
        else if (archiveFailed && performance.now() - moved > GRACE) throw Error('timeout');
        before = now;
        progress();
        const lacking = spans.filter(({ piece }) => !have.has(piece));
        if (lacking.every(({ piece }) => given.has(piece))) {
          const text = new Uint8Array(total);
          for (const span of spans) {
            const { from, to } = within(span, file);
            const start = from + file.offset - span.start;
            text.set(have.get(span.piece)?.subarray(start, start + to - from) ?? given.get(span.piece)?.data ?? [], from);
          }
          const used = lacking.flatMap(({ piece }) => given.get(piece)?.holder ?? []);
          try {
            return { text: await checked(text, file), archive: 0, readers: swarm.received + exchange.received };
          } catch (error) {
            // Whole pieces were already checked, so one of these readers sent something else.
            if (!used.length || ++wrong === 5) throw error;
            for (const holder of used) exchange.refuse(holder);
            given.clear();
          }
        }
        const next = lacking.find((span) => edges.includes(span) && !given.has(span.piece) && ![...exchange.wires].some((wire) => wire.peerPieces.get(span.piece)));
        const holder = next && !asking ? exchange.holder() : undefined;
        if (next && holder) void ask(next, holder);
        await pause(100, both);
      }
    };
    const fromArchive = async () => {
      const waiting = () => performance.now() - started < HEAD_START || performance.now() - moved < 1000;
      while (swarm && !broken && waiting()) await pause(60, both);
      const text = await whole(address('download', book.id, file.path), total, both, (n) => {
        received = n;
        progress();
      });
      return { text: await checked(text, file), archive: total, readers: 0 };
    };
    const archive = fromArchive().catch((error: unknown) => {
      archiveFailed = true;
      moved = performance.now();
      problem = messageOf(error);
      throw error;
    });
    const { text, ...origin } = await Promise.any([fromReaders(), archive]).catch(() => {
      throw Error(problem);
    });
    const ends = new Map([...have].filter(([piece]) => edges.some((span) => span.piece === piece)));
    const sha256 = toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', text)));
    return { file: { path: book.id + '/' + file.path, bytes: total, sha256, ...origin }, contents: { text, torrent: bare(torrent), ends } };
  } finally {
    own.abort();
    client?.destroy();
  }
}

export async function share(book: Named, { text, torrent: raw, ends }: Contents, trackers: string[], report: Report, signal: AbortSignal): Promise<{ uploaded: number }> {
  report({ event: 'connecting' });
  const torrent = await readTorrent(raw, book);
  const file = fileOf(torrent, book, 'text');
  await checked(text, file);
  const client = await connect(trackers).catch(() => null);
  if (!client) throw Error('browser');
  try {
    const have = new Map(ends);
    for (const span of piecesOf(torrent, file)) {
      if (!isShared(span, file)) have.set(span.piece, text.slice(span.start - file.offset, span.end - file.offset));
    }
    signal.throwIfAborted();
    let broken = false;
    const swarm = join(client, trackers, bare(torrent), have, () => (broken = true));
    const exchange = new Exchange(swarm, text);
    if (!(await until(() => broken || swarm.ready, GRACE, signal)) || broken) throw Error('worker');
    report({ event: 'seeding' });
    const uploaded = () => swarm.uploaded + exchange.sent;
    while (!signal.aborted) {
      if (broken) throw Error('worker');
      report({ event: 'sharing', uploaded: uploaded(), readers: swarm.numPeers });
      await pause(1000, signal).catch(() => {});
    }
    return { uploaded: uploaded() };
  } finally {
    client.destroy();
  }
}
