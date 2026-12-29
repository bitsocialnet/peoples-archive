// Sources that somebody shared in a community the reader follows, since the reader last knew what was there.
// The app only points them out. Adding one is up to the reader, so nobody can put files into another person's search.
//
// What was there when the reader began to follow a community is not new. After that, a source is new until
// the reader adds it or hides it, or until it is taken down. It goes by which sources were seen and not by
// their dates, because a post that waited for a moderator shows up with an old one.
import type { NewSource } from '../src/bridge.ts';
import { newest } from './following.ts';
import type { Community } from './network.ts';

type Known = { title: string; seen: string[]; news: Omit<NewSource, 'community' | 'title'>[] };
type Env = {
  // The communities that the reader follows now.
  followed: () => ReadonlySet<string>;
  // Whether the reader has this source, or made it.
  has: (key: string, author: string) => boolean;
  save: (saved: string) => void | Promise<void>;
};
// Of each community. Whatever is older can still be found there.
const MAX_NEWS = 100;
const MAX_SEEN = 2000;

export class News {
  private known: Record<string, Known> = {};
  // Communities that were read before the reader began to follow them.
  private readonly read = new Map<string, Known>();
  private readonly env: Env;
  constructor(env: Env) {
    this.env = env;
  }

  load(saved?: string): void {
    try {
      if (saved) this.known = JSON.parse(saved) as Record<string, Known>;
    } catch {}
  }
  // What is saved.
  get text(): string {
    return JSON.stringify(this.known);
  }
  private commit(change: Record<string, Known>): void {
    this.set({ ...this.known, ...change });
  }
  private set(next: Record<string, Known>): void {
    if (JSON.stringify(next) === this.text) return;
    this.known = next;
    void Promise.resolve(this.env.save(this.text)).catch(() => {});
  }

  view(): NewSource[] {
    const followed = this.env.followed();
    return Object.entries(this.known)
      .flatMap(([community, { title, news }]) =>
        followed.has(community) ? news.filter(({ key, author }) => !this.env.has(key, author)).map((source) => ({ ...source, community, title })) : [],
      )
      .sort((a, b) => b.timestamp - a.timestamp);
  }

  // Every time the app reads a community, for whatever reason.
  hear({ key, title, posts }: Pick<Community, 'key' | 'title' | 'posts'>): void {
    const shared = newest(posts);
    const keys = shared.map((source) => source.key);
    const before = this.known[key];
    if (!before || !this.env.followed().has(key)) {
      this.read.set(key, { title, seen: keys.slice(0, MAX_SEEN), news: [] });
      this.follow();
      return;
    }
    const seen = new Set(before.seen);
    const news = shared.filter((source) => !seen.has(source.key) && !this.env.has(source.key, source.author)).slice(0, MAX_NEWS);
    const isNew = new Set(news.map((source) => source.key));
    this.commit({
      [key]: {
        title,
        // A node can answer with an older copy, so what isn't there now was still seen.
        seen: [...new Set([...keys.filter((k) => !isNew.has(k)), ...before.seen])].slice(0, MAX_SEEN),
        news: news.map(({ key: source, author, timestamp, post: { name, about, count } }) => ({ key: source, name, about, count, author, timestamp })),
      },
    });
  }
  // Remember what was in a community when the reader began to follow it.
  follow(): void {
    const started = [...this.env.followed()].flatMap((key) => {
      const read = this.read.get(key);
      return read && !this.known[key] ? [[key, read] as const] : [];
    });
    if (started.length) this.commit(Object.fromEntries(started));
  }
  // The reader stopped following some.
  unfollow(): void {
    const followed = this.env.followed();
    const left = Object.entries(this.known).filter(([key]) => followed.has(key));
    if (left.length === Object.keys(this.known).length) return;
    this.set(Object.fromEntries(left));
  }

  // The reader added these, or doesn't want them.
  hide(keys: readonly string[]): boolean {
    const hidden = new Set(keys);
    const changed = Object.entries(this.known).flatMap(([community, { title, seen, news }]) => {
      const gone = news.filter((source) => hidden.has(source.key)).map((source) => source.key);
      return gone.length
        ? [[community, { title, seen: [...new Set([...gone, ...seen])].slice(0, MAX_SEEN), news: news.filter((source) => !hidden.has(source.key)) }] as const]
        : [];
    });
    this.commit(Object.fromEntries(changed));
    return changed.length > 0;
  }
  communityOf(key: string): string | undefined {
    return this.view().find((source) => source.key === key)?.community;
  }
}
