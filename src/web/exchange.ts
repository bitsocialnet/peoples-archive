// Lets browsers hand each other the text itself.
//
// BitTorrent readers exchange whole pieces. The first and last piece of a text
// also hold bytes of the files next to it, which a browser that got the text
// from archive.org does not have. For about half of the books, no piece is made
// of the text alone. So browsers also speak this small extension (BEP 10):
//
//   0 from length   please send this part of the text
//   1 from bytes    here it is
//
// Numbers take four bytes. "pa_text" in the handshake says who has the text.
// Nothing here proves that the bytes are right. The caller checks the finished
// text against the SHA-1 in the torrent.
import type { Extension, Swarm, Wire } from 'webtorrent/dist/webtorrent.min.js';
import type { Bytes } from '../lib/torrent.ts';

const NAME = 'pa_text';
const BLOCK = 16 * 1024;
const AHEAD = 32; // Blocks asked for before the first one has arrived.
const PATIENCE = 10_000; // Without a new block.
const MOST = 4; // Times that one connection may ask for the whole text.

export type Range = { from: number; to: number };
export type Holder = { wire: Wire; answer?: (from: number, data: Bytes) => void; closed?: () => void };

function message(kind: 0 | 1, from: number, rest: Bytes | number): Bytes {
  const data = new Uint8Array(typeof rest === 'number' ? 9 : 5 + rest.length);
  const numbers = new DataView(data.buffer);
  data[0] = kind;
  numbers.setUint32(1, from);
  if (typeof rest === 'number') numbers.setUint32(5, rest);
  else data.set(rest, 5);
  return data;
}

export class Exchange {
  received = 0;
  sent = 0;
  readonly wires = new Set<Wire>();
  private readonly holders = new Map<Wire, Holder>();
  private readonly refused = new Set<string>();

  constructor(swarm: Swarm, text?: Bytes) {
    swarm.on('wire', (wire) => {
      this.wires.add(wire);
      wire.on('close', () => {
        this.wires.delete(wire);
        this.holders.get(wire)?.closed?.();
        this.holders.delete(wire);
      });
      if (text) wire.extendedHandshake[NAME] = 1;
      const { holders, refused } = this;
      let allowed = text ? text.length * MOST : 0;
      const give = (from: number, length: number) => {
        if (!text || !length || length > BLOCK || from + length > text.length || length > allowed) return;
        allowed -= length;
        this.sent += length;
        wire.extended(NAME, message(1, from, text.slice(from, from + length)));
      };
      class TextExtension implements Extension {
        onExtendedHandshake(handshake: Record<string, unknown>) {
          if (handshake[NAME] === 1 && !refused.has(wire.peerId)) holders.set(wire, { wire });
        }
        onMessage(raw: Uint8Array) {
          if (raw.length < 5) return;
          const data = new Uint8Array(raw);
          const numbers = new DataView(data.buffer);
          if (data[0] === 0 && data.length === 9) give(numbers.getUint32(1), numbers.getUint32(5));
          else if (data[0] === 1) holders.get(wire)?.answer?.(numbers.getUint32(1), data.subarray(5));
        }
      }
      // WebTorrent looks the name up here.
      Object.defineProperty(TextExtension.prototype, 'name', { value: NAME });
      wire.use(TextExtension);
    });
  }

  // Somebody who has the text and is not sending any of it yet.
  holder(): Holder | undefined {
    return [...this.holders.values()].find((holder) => !holder.answer);
  }
  // Their bytes did not make the right text.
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
