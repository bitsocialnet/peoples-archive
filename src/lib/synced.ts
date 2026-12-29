// One setting that several tabs have in memory. Each saves all of it at once, so instead of that, this
// repeats what changed here on top of what is saved by then. Saving can fail, and then it goes along later.
import { merge } from './merge.ts';

export type State = { text: () => string; load: (text: string) => void };
// `change` reads and writes in one step, so no other tab can save in between. It gives what is saved now.
export type Disk = { read: () => Promise<string | undefined>; change: (next: (now: string | undefined) => string) => Promise<string> };
type Change = { from: string; to: string };

function together({ from, to }: Change, now: string): string {
  if (now === from) return to;
  try {
    return JSON.stringify(merge(JSON.parse(from), JSON.parse(to), JSON.parse(now)));
  } catch {
    return to;
  }
}
const repeat = (changes: readonly Change[], saved: string) => changes.reduce((now, change) => together(change, now), saved);

export class Synced {
  // What changed here and isn't saved yet, one thing after the other. The last one counts, also if it
  // only undoes the one before: something else may have come in from another tab between them.
  private changes: Change[] = [];
  private seen: string;
  private last: Promise<unknown> = Promise.resolve();
  private readonly first: string;
  private readonly state: State;
  private readonly disk: Disk;
  constructor(state: State, disk: Disk) {
    this.state = state;
    this.disk = disk;
    this.first = this.seen = state.text();
  }
  save(): Promise<void> {
    this.note();
    return this.inTurn(async () => {
      let count = 0;
      try {
        const saved = await this.disk.change((now = this.first) => {
          this.note();
          count = this.changes.length;
          return repeat(this.changes, now);
        });
        this.changes.splice(0, count);
        this.show(saved);
      } catch (error) {
        // They follow on each other, so one can stand for all of them.
        const [oldest, newest] = [this.changes.at(0), this.changes.at(-1)];
        if (oldest && newest) this.changes = [{ from: oldest.from, to: newest.to }];
        throw error;
      }
    });
  }
  // Another tab saved something.
  catchUp(): Promise<void> {
    return this.inTurn(async () => {
      const saved = await this.disk.read();
      if (saved !== undefined) this.show(saved);
    });
  }
  private note(): void {
    const to = this.state.text();
    if (to === this.seen) return;
    this.changes.push({ from: this.seen, to });
    this.seen = to;
  }
  // One at a time, so that each starts from what the one before it left.
  private inTurn(work: () => Promise<void>): Promise<void> {
    const done = this.last.then(work);
    this.last = done.catch(() => {});
    return done;
  }
  // Loads what is saved, with what isn't yet still on top of it.
  private show(saved: string): void {
    this.note();
    const now = repeat(this.changes, saved);
    if (now !== this.seen) this.state.load(now);
    this.seen = this.state.text();
    this.changes = now === saved ? [] : [{ from: saved, to: now }];
  }
}
