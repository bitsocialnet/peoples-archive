// The app can be open in several tabs. Each has the reader's settings in memory, so they tell each other
// when they saved one. Without this, a tab would undo what was saved in another since it opened.
import { Synced } from '../lib/synced.ts';
import type { State } from '../lib/synced.ts';
import { changeSetting, setting } from './saved.ts';

export type Shared = 'lists' | 'connections' | 'talk' | 'directories';
const tabs = new BroadcastChannel('settings');
const synced = new Map<Shared, Synced>();

export async function saveSetting(name: Shared): Promise<void> {
  await synced.get(name)?.save();
  tabs.postMessage(name);
}
// A name and its key belong together, so they are never merged. Whoever changes them looks at what is saved first.
export async function changeMe(next: (now: string | undefined) => string): Promise<string> {
  const saved = await changeSetting('me', next);
  tabs.postMessage('me');
  return saved;
}
// From here on, every tab shows what the others save. This starts once the settings are in memory.
export function openTabs(states: Record<Shared, State>, loadMe: (text: string) => void): void {
  for (const name of Object.keys(states) as Shared[])
    synced.set(name, new Synced(states[name], { read: () => setting(name), change: (next) => changeSetting(name, next) }));
  const hear = async (name: Shared | 'me') => {
    if (name !== 'me') return synced.get(name)?.catchUp();
    const saved = await setting(name);
    if (saved !== undefined) loadMe(saved);
  };
  tabs.addEventListener('message', ({ data }: MessageEvent<Shared | 'me'>) => void hear(data));
  // Something may have been saved since this tab read it.
  for (const name of ['me', ...synced.keys()] as const) void hear(name);
}
