// The order of what people share: the newest first, or the ones with the most votes.
import type { SharedSource } from '../bridge.ts';

export type SharedSort = 'new' | 'top';
const orders: Record<SharedSort, (a: SharedSource, b: SharedSource) => number> = {
  new: (a, b) => b.timestamp - a.timestamp,
  top: (a, b) => b.votes - a.votes || b.replies - a.replies || b.timestamp - a.timestamp,
};
// Somebody can share the same source in several communities. It shows up once, where it has the most votes.
export function inOrder(shared: readonly SharedSource[], sort: SharedSort): SharedSource[] {
  const best = new Map<string, SharedSource>();
  for (const source of shared) {
    const last = best.get(source.key);
    if (!last || orders.top(source, last) < 0) best.set(source.key, source);
  }
  return [...best.values()].sort(orders[sort]);
}
