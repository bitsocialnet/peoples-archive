// One setting that several tabs have in memory. Each saves all of it at once, so before that it brings in
// what the others saved. What only this tab changed stays on top, also when saving it failed.
import { merge } from './merge.ts';

export type State = { text: () => string; load: (text: string) => void };
// `change` reads and writes in one step, so no other tab can save in between. It gives what is saved now.
export type Disk = { read: () => Promise<string | undefined>; change: (next: (now: string | undefined) => string) => Promise<string> };

function together(base: string, mine: string, theirs: string): string {
  if (theirs === base) return mine;
  if (mine === base) return theirs;
  try {
    return JSON.stringify(merge(JSON.parse(base), JSON.parse(mine), JSON.parse(theirs)));
  } catch {
    return mine;
  }
}

export class Synced {
  // What is saved, as this tab reads it. Whatever differs from it was changed here since.
  private known: string;
  private last: Promise<unknown> = Promise.resolve();
  private readonly state: State;
  private readonly disk: Disk;
  constructor(state: State, disk: Disk) {
    this.state = state;
    this.disk = disk;
    this.known = state.text();
  }
  save(): Promise<void> {
    return this.inTurn(async () => {
      let mine = '';
      const saved = await this.disk.change((now) => {
        mine = this.state.text();
        return now === undefined ? mine : together(this.known, mine, now);
      });
      this.show(mine, saved);
    });
  }
  // Another tab saved something.
  catchUp(): Promise<void> {
    return this.inTurn(async () => {
      const saved = await this.disk.read();
      if (saved !== undefined) this.show(this.known, saved);
    });
  }
  // One at a time, so that each starts from what the one before it left.
  private inTurn(work: () => Promise<void>): Promise<void> {
    const done = this.last.then(work);
    this.last = done.catch(() => {});
    return done;
  }
  // Loads what is saved, with everything that changed here since `base` still on top of it.
  private show(base: string, saved: string): void {
    const here = this.state.text();
    if (saved !== base) this.state.load(saved);
    this.known = saved === base ? base : this.state.text();
    if (saved !== base && here !== base) this.state.load(together(base, here, this.known));
  }
}
