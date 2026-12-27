// Lets browsers hand each other a file itself.
//
// BitTorrent readers exchange whole pieces. The first and last piece of a file
// also hold bytes of the files next to it, which a browser that got the file
// from archive.org does not have. For about half of the plain texts, no piece is
// made of the text alone. So browsers also speak this small extension (BEP 10):
//
//   0 from length   please send this part
//   1 from bytes    here it is
//
// `from` counts from the start of the torrent and takes eight bytes, `length`
// takes four. "pa_file" in the handshake says which parts somebody has, as
// "from-to", with commas between them. Nothing here proves that the bytes are
// right. The caller checks the finished file against the SHA-1 in the torrent.
import type { Extension, Swarm, Wire } from 'webtorrent/dist/webtorrent.min.js';
import type { Bytes } from '../lib/torrent.ts';

const NAME = 'pa_file';
const BLOCK = 16 * 1024;
const AHEAD = 32; // Blocks asked for before the first one has arrived.
const PATIENCE = 10_000; // Without a new block.
const MOST = 4; // Times that one connection may ask for everything.
const MAX_PARTS = 32;

export type Range = { from: number; to: number };
// Part of the torrent, from byte `from`.
export type Part = { from: number; data: Bytes };
export type Holder = { wire: Wire; has: Range[]; answer?: (from: number, data: Bytes) => void; closed?: () => void };

function message(kind: 0 | 1, from: number, rest: Bytes | number): Bytes {
  const data = new Uint8Array(typeof rest === 'number' ? 13 : 9 + rest.length);
  const numbers = new DataView(data.buffer);
  data[0] = kind;
  numbers.setBigUint64(1, BigInt(from));
  if (typeof rest === 'number') numbers.setUint32(9, rest);
  else data.set(rest, 9);
  return data;
}
function rangesIn(value: unknown): Range[] {
  if (!(value instanceof Uint8Array) || value.length > MAX_PARTS * 34) return [];
  const pairs = new TextDecoder().decode(value).split(',', MAX_PARTS);
  return pairs.flatMap((pair) => {
    const [, from, to] = /^(\d{1,15})-(\d{1,15})$/.exec(pair) ?? [];
    return from ? [{ from: Number(from), to: Number(to) }] : [];
  });
}

export class Exchange {
  received = 0;
  sent = 0;
  readonly wires = new Set<Wire>();
  private readonly holders = new Map<Wire, Holder>();
  private readonly refused = new Set<string>();

  constructor(swarm: Swarm, parts: readonly Part[] = []) {
    swarm.on('wire', (wire) => {
      this.wires.add(wire);
      wire.on('close', () => {
        this.wires.delete(wire);
        this.holders.get(wire)?.closed?.();
        this.holders.delete(wire);
      });
      if (parts.length) wire.extendedHandshake[NAME] = parts.map(({ from, data }) => `${from}-${from + data.length}`).join(',');
      const { holders, refused } = this;
      let allowed = parts.reduce((n, { data }) => n + data.length, 0) * MOST;
      const give = (from: number, length: number) => {
        const part = parts.find((p) => from >= p.from && from + length <= p.from + p.data.length);
        if (!part || !length || length > BLOCK || length > allowed) return;
        allowed -= length;
        this.sent += length;
        wire.extended(NAME, message(1, from, part.data.slice(from - part.from, from - part.from + length)));
      };
      class FileExtension implements Extension {
        onExtendedHandshake(handshake: Record<string, unknown>) {
          const has = rangesIn(handshake[NAME]);
          if (has.length && !refused.has(wire.peerId)) holders.set(wire, { wire, has });
        }
        onMessage(raw: Uint8Array) {
          if (raw.length < 9) return;
          const data = new Uint8Array(raw);
          const numbers = new DataView(data.buffer);
          const from = Number(numbers.getBigUint64(1));
          if (data[0] === 0 && data.length === 13) give(from, numbers.getUint32(9));
          else if (data[0] === 1) holders.get(wire)?.answer?.(from, data.subarray(9));
        }
      }
      // WebTorrent looks the name up here.
      Object.defineProperty(FileExtension.prototype, 'name', { value: NAME });
      wire.use(FileExtension);
    });
  }

  // Somebody who has these bytes and is not sending anything yet.
  holder({ from, to }: Range): Holder | undefined {
    return [...this.holders.values()].find((holder) => !holder.answer && holder.has.some((h) => from >= h.from && to <= h.to));
  }
  // Their bytes did not make the right file.
  refuse({ wire }: Holder): void {
    this.refused.add(wire.peerId);
    this.holders.delete(wire);
    wire.destroy();
  }
  ask(holder: Holder, { from, to }: Range, signal: AbortSignal): Promise<Bytes> {
    return new Promise((resolve, reject) => {
      const result = new Uint8Array(to - from);
      const waiting = new Set<number>();
      let next = from;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const end = (finish: () => void) => {
        clearTimeout(timer);
        signal.removeEventListener('abort', stop);
        holder.answer = holder.closed = undefined;
        finish();
      };
      const fail = () => end(() => reject(Error('timeout')));
      const stop = () => end(() => reject(Error('cancelled')));
      const more = () => {
        clearTimeout(timer);
        timer = setTimeout(fail, PATIENCE);
        for (; waiting.size < AHEAD && next < to; next += BLOCK) {
          waiting.add(next);
          holder.wire.extended(NAME, message(0, next, Math.min(BLOCK, to - next)));
        }
      };
      holder.answer = (at, data) => {
        // Blocks that nobody asked for change nothing.
        if (data.length !== Math.min(BLOCK, to - at) || !waiting.delete(at)) return;
        result.set(data, at - from);
        this.received += data.length;
        if (waiting.size || next < to) more();
        else end(() => resolve(result));
      };
      holder.closed = fail;
      if (signal.aborted) stop();
      else {
        signal.addEventListener('abort', stop, { once: true });
        more();
      }
    });
  }
}
