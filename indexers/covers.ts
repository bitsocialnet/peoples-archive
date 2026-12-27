// Where the picture of a book's cover comes from. In this order:
//
//   packs     small covers that came with the list, from whoever serves the list
//   device    covers that were shown before
//   archive   https://archive.org, for the books it scanned
//
// The first two tell nobody which books are on the screen. The archive sees the
// reader's IP address and which covers it is asked for, so it is only asked if
// the reader allows it. Without a picture, the app draws a cover itself.
import { hasNotice, imageType } from '../catalogue/covers.ts';

type Bytes = Uint8Array<ArrayBuffer>;
type Env = {
  packed: (list: string, n: number) => Promise<Bytes | undefined>;
  get: (id: string) => Promise<Bytes | undefined>;
  put: (id: string, data: Bytes) => Promise<void>;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
};
const MAX_BYTES = 400 * 1024;
const PATIENCE = 15_000;
// After this many failures in a row, leave the archive alone for a while.
const FAILURES = 4;
const REST = 2 * 60_000;
export const isItem = (id: unknown): id is string =>
  typeof id === 'string' && /^[A-Za-z0-9][\w.-]{0,99}$/.test(id) && !id.includes('..') && !/^[a-f0-9]{40}(?:\.|$)/.test(id);

export class Covers {
  private readonly env: Env;
  private readonly without = new Set<string>();
  private failures = 0;
  private rest = 0;
  constructor(env: Env) {
    this.env = env;
  }

  async get(id: string, at: { list: string; n: number } | undefined, archive: boolean): Promise<Bytes | undefined> {
    const packed = at && (await this.env.packed(at.list, at.n).catch(() => undefined));
    const here = packed ?? (await this.env.get(id).catch(() => undefined));
    if (here || !archive || !isItem(id) || hasNotice(id) || this.without.has(id) || Date.now() < this.rest) return here;
    try {
      const response = await this.env.fetch(`https://archive.org/cors/${id}/__ia_thumb.jpg`, {
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(PATIENCE),
      });
      const data = response.ok && Number(response.headers.get('content-length') ?? 0) <= MAX_BYTES ? new Uint8Array(await response.arrayBuffer()) : undefined;
      if (!response.ok) await response.body?.cancel();
      if (response.status >= 500 || response.status === 429) throw Error('network');
      this.failures = 0;
      if (!data || data.length > MAX_BYTES || !imageType(data)) {
        this.without.add(id);
        return undefined;
      }
      await this.env.put(id, data).catch(() => {});
      return data;
    } catch {
      if (++this.failures >= FAILURES) {
        this.failures = 0;
        this.rest = Date.now() + REST;
      }
      return undefined;
    }
  }
}
