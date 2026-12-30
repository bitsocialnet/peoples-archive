// Every source that the app saw in a community since it was opened: what people share, how many liked it
// and how many wrote about it. This is only what is there to choose from. Nothing is added by itself, and
// nothing of this is saved.
import type { SharedSource } from '../src/bridge.ts';
import { newest } from './following.ts';
import type { Community } from './network.ts';

type Seen = Omit<SharedSource, 'voted'>;
// Of each community, the newest ones and those with the most votes.
const NEWEST = 40;
const BEST = 20;
const MAX_COMMUNITIES = 40;

export class Shared {
  private readonly communities = new Map<string, Seen[]>();
  private all: Seen[] = [];

  hear({ key, title, voting = true, posts }: Pick<Community, 'key' | 'title' | 'voting' | 'posts'>): void {
    const sources = newest(posts)
      .map(({ key: source, cid, author, alias = '', timestamp, edited, votes = 0, replies = 0, post: { name, about, count } }): Seen => {
        const changed = edited && edited > timestamp ? { edited } : {};
        return { key: source, cid, name, about, count, author, alias, timestamp, ...changed, votes, replies, voting, community: key, title };
      })
      .sort((a, b) => b.timestamp - a.timestamp);
    const best = sources
      .slice(NEWEST)
      .sort((a, b) => b.votes - a.votes)
      .slice(0, BEST);
    this.communities.delete(key);
    this.communities.set(key, [...sources.slice(0, NEWEST), ...best]);
    for (const old of this.communities.keys()) if (this.communities.size > MAX_COMMUNITIES) this.communities.delete(old);
    this.all = [...this.communities.values()].flat();
  }
  view(): readonly Seen[] {
    return this.all;
  }
  communityOf(key: string): string | undefined {
    return this.all.find((source) => source.key === key)?.community;
  }
}
