// Slow or synchronous work runs in a thread of its own: the search database, and
// the Bitsocial client. Both apps ask such a thread questions in this way, from
// Electron's main process or from a web page.
import type { Shelves } from './shelves.ts';

export type Question = { id: number; method: string; args: unknown[] };
export type Answer = { id: number; result?: unknown; reason?: string };
export type Searching = Pick<Shelves, 'search' | 'facet' | 'counts' | 'get' | 'find' | 'rows'>;
// `rest` is what is still to fetch, in bytes, when that waits for the reader.
// `kinds` says how many of the rows are of each kind.
type Progress = { event: 'progress'; list: string; ready: number; kinds: number[]; complete: boolean; rest?: number };
// A list that was found in a community. Whoever runs the thread gets its parts one by one.
type Need = { event: 'need'; list: string; part: number };
type Broken = { event: 'broken'; list: string };
export type FromSearch = Answer | Progress | Need | Broken;
// Every list with a manifest, in the reader's order. `base` is where the one that comes with the app is.
export type Listed = { key: string; on: boolean; manifest: string; base?: string };
// Without `data`, the part could not be had. `again` asks once more for the parts
// that were missing, or also for the rest, which waits for the reader in the web app.
export type ToSearch = Question | { lists: Listed[] } | { insert: string; part: number; data?: Uint8Array<ArrayBuffer> } | { again: 'missing' | 'rest' };

type Methods<T> = { [K in keyof T]: T[K] extends (...args: infer A) => infer R ? (...args: A) => R : never };
export class Questions<T> {
  private readonly waiting = new Map<number, { resolve: (value: never) => void; reject: (error: Error) => void }>();
  private readonly send: (question: Question) => void;
  private last = 0;
  constructor(send: (question: Question) => void) {
    this.send = send;
  }
  ask<M extends keyof T & string>(method: M, ...args: Parameters<Methods<T>[M]>): Promise<Awaited<ReturnType<Methods<T>[M]>>> {
    const id = ++this.last;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      this.send({ id, method, args });
    });
  }
  receive({ id, result, reason }: Answer): void {
    const asked = this.waiting.get(id);
    this.waiting.delete(id);
    if (reason !== undefined) asked?.reject(Error(reason));
    else asked?.resolve(result as never);
  }
  stop(): void {
    for (const { reject } of this.waiting.values()) reject(Error('stopped'));
    this.waiting.clear();
  }
}

// Only the methods named here can be asked for.
export function respond<T extends object>(target: T, allowed: readonly (keyof T & string)[], { id, method, args }: Question): Answer | Promise<Answer> {
  const refuse = (error: unknown): Answer => ({ id, reason: error instanceof Error ? error.message : 'worker' });
  try {
    const name = allowed.find((m) => m === method);
    if (!name) throw Error('Unknown method');
    const result = (target[name] as (...values: unknown[]) => unknown).apply(target, args);
    return result instanceof Promise ? result.then((value: unknown): Answer => ({ id, result: value }), refuse) : { id, result };
  } catch (error) {
    return refuse(error);
  }
}
export const searching = ['search', 'facet', 'counts', 'get', 'find', 'rows'] as const;
