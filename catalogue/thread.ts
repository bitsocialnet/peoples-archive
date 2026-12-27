// SQLite is synchronous, so a store runs in a thread of its own. Both apps ask
// it questions in this way: from Electron's main process, or from a web page.
import type { Store } from './store.ts';

type Asked = Pick<Store, 'search' | 'facet' | 'get'>;
type Method = keyof Asked;
export type Question = { id: number; method: Method; args: unknown[] };
export type Answer = { id: number; result?: unknown; failed?: boolean };
export type Progress = { event: 'progress'; ready: number; complete: boolean; rest?: number };

export class Questions {
  private readonly waiting = new Map<number, { resolve: (value: never) => void; reject: (error: Error) => void }>();
  private readonly send: (question: Question) => void;
  private last = 0;
  constructor(send: (question: Question) => void) {
    this.send = send;
  }
  ask<M extends Method>(method: M, ...args: Parameters<Asked[M]>): Promise<ReturnType<Asked[M]>> {
    const id = ++this.last;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      this.send({ id, method, args });
    });
  }
  receive({ id, result, failed }: Answer): void {
    const asked = this.waiting.get(id);
    this.waiting.delete(id);
    if (failed) asked?.reject(Error('Search failed'));
    else asked?.resolve(result as never);
  }
  stop(): void {
    for (const { reject } of this.waiting.values()) reject(Error('Search stopped'));
    this.waiting.clear();
  }
}

export function respond(store: Store, { id, method, args }: Question): Answer {
  const methods: { [M in Method]: Asked[M] } = {
    search: (query) => store.search(query),
    facet: (name, query) => store.facet(name, query),
    get: (n) => store.get(n),
  };
  try {
    if (!Object.hasOwn(methods, method)) throw Error('Unknown method');
    return { id, result: (methods[method] as (...values: unknown[]) => unknown)(...args) };
  } catch {
    return { id, failed: true };
  }
}
