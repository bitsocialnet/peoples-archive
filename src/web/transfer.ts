// Gets one file of a book into the browser, and shares it with others.
//
//   readers    over WebRTC: other browsers, and the Mac app
//   archive    https://archive.org, for its own books, when readers do not have it
//
// Both are checked against the torrent ID in the list, as in the Mac app, which
// checks piece by piece. The first and last piece also hold bytes of the files
// next to this one, and a page can't always get those. So for a book from the
// archive it checks the finished file against the file's own SHA-1, which the
// archive's torrents list too. Other torrents don't, so there every piece has to
// arrive whole.
import type WebTorrent from 'webtorrent/dist/webtorrent.min.js';
import type { PieceStore, Swarm } from 'webtorrent/dist/webtorrent.min.js';
import { toHex } from '../../catalogue/format.ts';
import type { Book, Format } from '../../catalogue/format.ts';
import type { SavedFile } from '../bridge.ts';
import { WEB_LIMIT, looksRight } from '../lib/formats.ts';
import type { FileLists } from '../lib/formats.ts';
import { addressServer } from '../lib/network.ts';
import { bare, fileOf, isShared, openTorrent, pathIn, piecesOf, readTorrent, sha1 } from '../lib/torrent.ts';
import type { Bytes, Span, TorrentFile } from '../lib/torrent.ts';
import { Exchange } from './exchange.ts';
import type { Holder, Part, Range } from './exchange.ts';

const HEAD_START = 3000; // Readers get this long before the archive is asked.
const GRACE = 25_000; // Without a new byte from readers, once the archive has failed.
const PATIENCE = 30_000; // Without a new byte from the archive.
const ASKING = 45_000; // For the file list of a magnet link.

type Named = Pick<Book, 'id' | 'btih' | 'files'>;
export type Report = (news: { event: string; bytes?: number; done?: number; total?: number; readers?: number; uploaded?: number }) => void;
// One file, and the torrent it belongs to. `ends` are the pieces that also hold
// bytes of neighbouring files, if a reader had them. The Mac app can only take
// whole pieces, so they are worth passing on.
export type Contents = { data: Bytes; torrent: Bytes; ends: Map<number, Bytes> };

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
const aborted = (signal: AbortSignal) => new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(Error('cancelled')), { once: true }));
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

// Without a SHA-1 of its own, the file is right because all of its pieces are.
async function checked(data: Bytes, file: TorrentFile, format: Format): Promise<Bytes> {
  if (data.length !== file.bytes || (file.sha1 && (await sha1(data)) !== file.sha1)) throw Error('changed');
  if (!looksRight(format, data)) throw Error('integrity');
  return data;
}
// The part of the file that one piece holds, counted from the start of the torrent.
const within = ({ start, end }: Span, { offset, bytes }: TorrentFile): Range => ({ from: Math.max(start, offset), to: Math.min(end, offset + bytes) });

export async function download(
  book: Named,
  format: Format,
  archive: FileLists,
  trackers: string[],
  report: Report,
  signal: AbortSignal,
): Promise<{ file: SavedFile; contents: Contents }> {
  report({ event: 'connecting' });
  // Whoever is first ends the other attempt.
  const own = new AbortController();
  const both = AbortSignal.any([signal, own.signal]);
  const client = await connect(trackers).catch(() => null);
  const have = new Map<number, Bytes>();
  let broken = false;
  let problem = 'timeout';
  try {
    // Only the archive's own books are there.
    const listed = book.files
      ? undefined
      : await Promise.race([archive.get(book), aborted(both)]).catch((error: unknown) => {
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
    const file = fileOf(torrent, book, format);
    if (!file.sha1 && !book.files) throw Error('integrity');
    if (file.bytes > WEB_LIMIT) throw Error('size');
    const spans = piecesOf(torrent, file);

    const edges = spans.filter((span) => isShared(span, file));
    const fromPeers = () => (swarm?.downloaded ?? 0) + (exchange?.received ?? 0);

    let received = 0;
    let archiveFailed = !!book.files;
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
          const data = new Uint8Array(total);
          for (const span of spans) {
            const { from, to } = within(span, file);
            data.set(have.get(span.piece)?.subarray(from - span.start, to - span.start) ?? given.get(span.piece)?.data ?? [], from - file.offset);
          }
          const used = lacking.flatMap(({ piece }) => given.get(piece)?.holder ?? []);
          try {
            return { data: await checked(data, file, format), archive: 0, readers: swarm.received + exchange.received };
          } catch (error) {
            // Whole pieces were already checked, so one of these readers sent something else.
            if (!used.length || ++wrong === 5) throw error;
            for (const holder of used) exchange.refuse(holder);
            given.clear();
          }
        }
        // Parts of a piece prove nothing on their own, so they only help with a file that has a SHA-1.
        const next = file.sha1
          ? lacking.find((span) => edges.includes(span) && !given.has(span.piece) && ![...exchange.wires].some((wire) => wire.peerPieces.get(span.piece)))
          : undefined;
        const holder = next && !asking ? exchange.holder(within(next, file)) : undefined;
        if (next && holder) void ask(next, holder);
        await pause(100, both);
      }
    };
    const fromArchive = async () => {
      if (book.files) throw Error('timeout');
      const waiting = () => performance.now() - started < HEAD_START || performance.now() - moved < 1000;
      while (swarm && !broken && waiting()) await pause(60, both);
      const data = await whole(address(format === 'text' ? 'download' : 'cors', book.id, file.path), total, both, (n) => {
        received = n;
        progress();
      });
      return { data: await checked(data, file, format), archive: total, readers: 0 };
    };
    const last = fromArchive().catch((error: unknown) => {
      archiveFailed = true;
      moved = performance.now();
      problem = messageOf(error);
      throw error;
    });
    const { data, ...origin } = await Promise.any([fromReaders(), last]).catch(() => {
      throw Error(problem);
    });
    const ends = new Map([...have].filter(([piece]) => edges.some((span) => span.piece === piece)));
    const sha256 = toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', data)));
    return { file: { path: pathIn(torrent, file), bytes: total, sha256, ...origin }, contents: { data, torrent: bare(torrent), ends } };
  } finally {
    own.abort();
    client?.destroy();
  }
}

// The file list of a torrent, from whoever has it. A page only reaches people whose program supports WebTorrent.
export async function askAround(btih: string, trackers: string[]): Promise<Bytes> {
  const client = await connect(trackers).catch(() => null);
  if (!client) throw Error('browser');
  try {
    let broken = false;
    const swarm = join(client, trackers, btih, new Map(), () => (broken = true));
    const found = await until(() => broken || swarm.ready, ASKING, new AbortController().signal);
    if (!found || broken || !swarm.torrentFile) throw Error('timeout');
    return bare(await openTorrent(new Uint8Array(swarm.torrentFile)));
  } finally {
    client.destroy();
  }
}

export async function share(book: Named, files: [Format, Contents][], trackers: string[], report: Report, signal: AbortSignal): Promise<{ uploaded: number }> {
  report({ event: 'connecting' });
  const torrent = await readTorrent(files[0][1].torrent, book);
  const have = new Map<number, Bytes>();
  const parts: Part[] = [];
  for (const [format, { data, ends }] of files) {
    const file = fileOf(torrent, book, format);
    await checked(data, file, format);
    for (const [piece, bytes] of ends) have.set(piece, bytes);
    for (const span of piecesOf(torrent, file)) if (!isShared(span, file)) have.set(span.piece, data.slice(span.start - file.offset, span.end - file.offset));
    parts.push({ from: file.offset, data });
  }
  const client = await connect(trackers).catch(() => null);
  if (!client) throw Error('browser');
  try {
    signal.throwIfAborted();
    let broken = false;
    const swarm = join(client, trackers, bare(torrent), have, () => (broken = true));
    const exchange = new Exchange(swarm, parts);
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
