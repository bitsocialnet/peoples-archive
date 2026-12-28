// The app can be open in several tabs. Each has the reader's settings in memory and saves a whole
// one at a time. Without this, it would undo what was saved in another tab since it opened.
import { merge } from '../lib/merge.ts';
import { changeSetting, setting } from './saved.ts';

export type Shared = 'lists' | 'connections' | 'talk' | 'me' | 'directories';
type Hear = (name: Shared, text: string) => void;

function together(base: string | undefined, mine: string, theirs: string | undefined): string {
  if (theirs === undefined || theirs === base) return mine;
  try {
    return JSON.stringify(merge(base && JSON.parse(base), JSON.parse(mine), JSON.parse(theirs)));
  } catch {
    return mine;
  }
}

const tabs = new BroadcastChannel('settings');
// What this tab last read or saved.
const known = new Map<Shared, string | undefined>();
let hear: Hear = () => {};
function take(name: Shared, text: string): void {
  known.set(name, text);
  hear(name, text);
}
async function catchUp(name: Shared): Promise<void> {
  const before = known.get(name);
  const now = await setting(name);
  // This tab saved something meanwhile, so what was read may be older.
  if (known.get(name) !== before) return catchUp(name);
  if (now !== undefined && now !== before) take(name, now);
}

export async function openSetting(name: Shared): Promise<string | undefined> {
  const text = await setting(name);
  known.set(name, text);
  return text;
}
// Gives what is saved now, which has the changes of other tabs in it too.
export async function saveSetting(name: Shared, text: string): Promise<string> {
  const before = known.get(name);
  known.set(name, text);
  try {
    const saved = await changeSetting(name, (now) => together(before, text, now));
    tabs.postMessage(name);
    // Another tab had saved something else. If this one has changed it again, the next save brings that along.
    if (saved !== text && known.get(name) === text) take(name, saved);
    return saved;
  } catch (error) {
    if (known.get(name) === text) known.set(name, before);
    throw error;
  }
}
// From here on, `hear` gets whatever the other tabs save. `first` is what this tab has when nothing was
// saved yet, so that only what the reader changes in it counts as a change.
export function hearTabs(first: Partial<Record<Shared, string>>, listener: Hear): void {
  hear = listener;
  for (const [name, text] of known) if (text === undefined) known.set(name, first[name]);
  tabs.addEventListener('message', ({ data }: MessageEvent<Shared>) => void catchUp(data));
  // Something may have been saved since this tab read it.
  for (const name of known.keys()) void catchUp(name);
}
