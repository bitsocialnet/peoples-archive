// Several lists, searched as one, in the order the reader put them.
//
// A book that is in two lists is shown once, as the first of them describes it.
// Sorted by use, the books of the first list come first. When something was typed, the best matches
// of every list come first, and the lists take turns, so that a small one is not buried by a large one.
import { BEST, PAGE, RANKS, facetLimits } from './store.ts';
import { kinds } from './format.ts';
import type { Kind } from './format.ts';
import type { Facet, FacetName, Filters, Order, Query, Store, StoredBook } from './store.ts';

type Entry = { key: string; store: Store };
// `list` is the key of one list, or empty for all of them.
export type Question = Query & { list: string };
export type FoundBook = StoredBook & { list: string; lists: string[] };
// The rows of one book in two lists, and how much of each had loaded then.
type Pair = { parts: [number, number]; rows: Map<string, [number, number]> };

const folded = (text: string) => text.replace(/[A-Z]/g, (c) => c.toLowerCase());
const compare = (a: string | number, b: string | number) => (a < b ? -1 : a > b ? 1 : 0);
const orders: Record<Exclude<Order, 'used'>, (a: StoredBook, b: StoredBook) => number> = {
  new: (a, b) => b.year - a.year,
  old: (a, b) => a.year - b.year,
  title: (a, b) => compare(folded(a.title), folded(b.title)),
  author: (a, b) => compare(folded(a.author), folded(b.author)) || a.year - b.year,
};

export class Shelves {
  private entries: Entry[] = [];
  private readonly pairs = new Map<string, Pair>();
  private readonly elsewhere = new Map<string, string[]>();
  private stamp = '';

  // The lists that are on, first one first.
  arrange(entries: Entry[]): void {
    this.entries = entries;
    for (const name of this.pairs.keys()) {
      if (!name.split('\n').every((key) => entries.some((e) => e.key === key))) this.pairs.delete(name);
    }
  }

  // Lists load while people search, so what they share is worked out when it is needed.
  private settle(): void {
    const stamp = JSON.stringify(this.entries.map(({ key, store }) => [key, store.manifest.created, store.parts]));
    if (stamp === this.stamp) return;
    this.stamp = stamp;
    const hidden = new Map<string, Set<number>>();
    this.elsewhere.clear();
    this.entries.forEach(({ key }, i) => {
      for (const { key: later } of this.entries.slice(i + 1)) {
        const [a, b] = [key, later].sort(compare);
        for (const [id, rows] of this.shared(a, b)) {
          const known = this.elsewhere.get(id) ?? [key];
          if (!known.includes(later)) this.elsewhere.set(id, [...known, later]);
          hidden.set(later, (hidden.get(later) ?? new Set()).add(rows[later === a ? 0 : 1]));
        }
      }
    });
    for (const { key, store } of this.entries) store.hide(hidden.get(key) ?? []);
  }
  private shared(a: string, b: string): Pair['rows'] {
    const name = a + '\n' + b;
    const [first, second] = [a, b].map((key) => this.store(key));
    if (!first || !second) return new Map();
    const pair = this.pairs.get(name);
    if (pair && pair.parts[0] === first.parts && pair.parts[1] === second.parts) return pair.rows;
    // Look the shorter list up in the longer one.
    const swapped = first.ready > second.ready;
    const [short, long] = swapped ? [second, first] : [first, second];
    const own = new Map<string, number>();
    const found = long.matches(short.ids());
    if (found.length) for (const { n, id } of short.matches(found.map((row) => row.id))) own.set(id, n);
    const rows: Pair['rows'] = new Map(found.map(({ n, id }) => [id, swapped ? [n, own.get(id) ?? 0] : [own.get(id) ?? 0, n]]));
    this.pairs.set(name, { parts: [first.parts, second.parts], rows });
    return rows;
  }
  private store(key: string): Store | undefined {
    return this.entries.find((e) => e.key === key)?.store;
  }

  private ask({ list = '', ...query }: Partial<Question>) {
    this.settle();
    return { query: { ...query, whole: !!list }, entries: this.entries.filter(({ key, store }) => store.parts && (!list || key === list)) };
  }
  search(asked: Partial<Question>): { rows: FoundBook[]; total: number } {
    const { query, entries } = this.ask(asked);
    const { order = 'used', offset = 0 } = query;
    const rows: FoundBook[] = [];
    let total = 0;
    const described = (key: string) => (book: StoredBook) => ({ ...book, list: key, lists: this.elsewhere.get(book.id) ?? [key] });
    if (order === 'used' || entries.length === 1) {
      const best = order === 'used' ? this.best(query, entries) : [];
      for (const { key, store, n } of best.slice(offset, offset + PAGE)) {
        const book = store.get(n);
        if (book) rows.push(described(key)(book));
      }
      // The ones above are the first matches of each list. Here are the others.
      const above = best.length ? BEST : 0;
      let skip = Math.max(0, offset - best.length);
      for (const { key, store } of entries) {
        const found = store.search({ ...query, offset: above + skip, limit: PAGE - rows.length });
        rows.push(...found.rows.map(described(key)));
        total += found.total;
        skip = Math.max(0, skip - Math.max(0, found.total - above));
      }
      return { rows, total };
    }
    for (const { key, store } of entries) {
      const found = store.search({ ...query, offset: 0, limit: offset + PAGE });
      rows.push(...found.rows.map(described(key)));
      total += found.total;
    }
    return { rows: rows.sort(orders[order]).slice(offset, offset + PAGE), total };
  }

  private best(query: Partial<Query>, entries: Entry[]) {
    return entries
      .flatMap(({ key, store }, place) => {
        const turns = Array.from({ length: RANKS }, () => 0);
        return store.best(query).map(({ n, rank }) => ({ key, store, n, rank, turn: turns[rank]++, place }));
      })
      .sort((a, b) => a.rank - b.rank || a.turn - b.turn || a.place - b.place);
  }

  facet(name: FacetName, asked: Partial<Filters & { list: string }>): Facet {
    const { query, entries } = this.ask(asked);
    const each = entries.map(({ store }) => ({ store, counts: new Map(store.facet(name, query)) }));
    const sum = () => {
      const all = new Map<string | number, number>();
      for (const { counts } of each) for (const [value, n] of counts) all.set(value, n + (all.get(value) ?? 0));
      return all;
    };
    // A list only names its largest groups. Ask it about the others that are shown.
    if (each.length > 1 && (name === 'language' || name === 'author')) {
      const shown = [...sum()].sort((a, b) => b[1] - a[1]).slice(0, facetLimits[name] * 2);
      for (const { store, counts } of each) {
        const unknown = shown.map(([value]) => value).filter((value) => !counts.has(value));
        if (unknown.length) for (const [value, n] of store.facet(name, query, unknown)) counts.set(value, n);
      }
    }
    const result: Facet = [...sum()];
    if (name === 'language' || name === 'author') return result.sort((a, b) => b[1] - a[1]).slice(0, facetLimits[name]);
    if (name === 'kind') return result.sort((a, b) => kinds.indexOf(a[0] as Kind) - kinds.indexOf(b[0] as Kind));
    return name === 'period' ? result.sort((a, b) => Number(a[0]) - Number(b[0])) : result;
  }

  // How many of each list's own books match, also those that another list shows.
  counts(asked: Partial<Question>): Facet {
    const { query, entries } = this.ask({ ...asked, list: '' });
    return entries.map(({ key, store }) => [key, store.search({ ...query, limit: 0, whole: true }).total]);
  }

  // A list as it is, for saving a copy of it.
  rows(list: string, after = 0): StoredBook[] {
    return this.store(list)?.rows(after) ?? [];
  }
  // These books, each as the first list that has it describes it.
  find(ids: readonly string[]): FoundBook[] {
    this.settle();
    const found = new Map<string, FoundBook>();
    for (const { key, store } of this.entries)
      for (const { n, id } of store.matches(ids)) {
        const book = found.has(id) ? undefined : this.get(key, n);
        if (book) found.set(id, book);
      }
    return ids.flatMap((id) => found.get(id) ?? []);
  }
  get(list: string, n: number): FoundBook | undefined {
    this.settle();
    const book = this.store(list)?.get(n);
    return book && { ...book, list, lists: this.elsewhere.get(book.id) ?? [list] };
  }
}
