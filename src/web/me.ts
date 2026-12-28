// The name and key that somebody writes with in this browser. They make it on
// purpose, and it exists nowhere else, so they also get a file with it.
import { MAX_NAME } from '../../profiles/profile.ts';
import { isPrivateKey, keyFile, newPrivateKey, publicKeyOf, readKeyFile } from '../../talk/key.ts';
import type { Writer } from '../../talk/key.ts';
import type { Browser, Me } from '../bridge.ts';
import { saveSetting } from './tabs.ts';

type Saved = Writer & { kept: boolean };
type Env = { saved?: string; changed: () => void; saveAs: (data: Blob, name: string) => void };
const nameIn = (v: string) => v.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
function read(saved = ''): Saved | null {
  try {
    const { name, key, privateKey, kept } = JSON.parse(saved) as Partial<Saved>;
    return name && key && isPrivateKey(privateKey) ? { name, key, privateKey, kept: kept === true } : null;
  } catch {
    return null;
  }
}

export function openMe({ saved, changed, saveAs }: Env): {
  view: () => Me | null;
  writer: () => Writer | undefined;
  load: (saved: string) => void;
  actions: Browser['me'];
} {
  let now = read(saved);
  // It counts only once this browser has written it down, together with what another tab changed.
  const set = async (next: Saved | null): Promise<boolean> => {
    try {
      now = read(await saveSetting('me', next ? JSON.stringify(next) : ''));
    } catch {
      return false;
    }
    changed();
    return true;
  };
  const save = async (): Promise<boolean> => {
    if (!now) return false;
    const { name, text } = keyFile(now);
    saveAs(new Blob([text], { type: 'text/plain;charset=utf-8' }), name);
    return true;
  };
  return {
    view: () => now && { key: now.key, name: now.name, kept: now.kept },
    load: (text) => {
      now = read(text);
    },
    writer: () => (now?.kept ? { name: now.name, key: now.key, privateKey: now.privateKey } : undefined),
    actions: {
      create: async (typed) => {
        const name = nameIn(typed);
        if (!name || now?.kept) return false;
        const privateKey = now?.privateKey ?? newPrivateKey();
        return (await set({ name, key: await publicKeyOf(privateKey), privateKey, kept: false })) && save();
      },
      save,
      confirm: async () => !!now && set({ ...now, kept: true }),
      restore: async (file) => {
        const found = readKeyFile(file);
        if (!found) return false;
        const { privateKey } = found;
        // Whoever has the file can always have this one back, but not one that was never saved.
        if (now?.kept && now.privateKey !== privateKey) return false;
        return set({ name: nameIn(found.name) || 'Reader', key: await publicKeyOf(privateKey), privateKey, kept: true });
      },
      rename: async (typed) => {
        const name = nameIn(typed);
        return !!now && !!name && set({ ...now, name });
      },
      remove: () => set(null),
    },
  };
}
