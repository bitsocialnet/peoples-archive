// The name and key that somebody writes with in this browser. They make it on
// purpose, and it exists nowhere else, so they also get a file with it.
import { MAX_NAME } from '../../profiles/profile.ts';
import { isPrivateKey, keyFile, newPrivateKey, publicKeyOf, readKeyFile } from '../../talk/key.ts';
import type { Writer } from '../../talk/key.ts';
import type { Browser, Me } from '../bridge.ts';

type Saved = Writer & { kept: boolean };
type Env = {
  saved?: string;
  // Reads and writes in one step, and gives what is saved now.
  change: (next: (now: string | undefined) => string) => Promise<string>;
  changed: () => void;
  saveAs: (data: Blob, name: string) => void;
};
const nameIn = (v: string) => v.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
function read(saved = ''): Saved | null {
  try {
    const { name, key, privateKey, kept } = JSON.parse(saved) as Partial<Saved>;
    return name && key && isPrivateKey(privateKey) ? { name, key, privateKey, kept: kept === true } : null;
  } catch {
    return null;
  }
}

export function openMe({ saved, change, changed, saveAs }: Env): {
  view: () => Me | null;
  writer: () => Writer | undefined;
  load: (saved: string) => void;
  actions: Browser['me'];
} {
  let now = read(saved);
  // It counts only once this browser has written it down. Another tab may have changed it since, so each
  // step starts from what is saved, and one that no longer fits changes nothing.
  const set = async (step: (at: Saved | null) => Saved | null | undefined): Promise<boolean> => {
    let done = false;
    try {
      now = read(
        await change((text = '') => {
          const next = step(read(text));
          done = next !== undefined;
          if (next === undefined) return text;
          return next ? JSON.stringify(next) : '';
        }),
      );
    } catch {
      return false;
    }
    changed();
    return done;
  };
  // Only for the key that is on the screen.
  const setThis = async (step: (at: Saved) => Saved): Promise<boolean> => {
    const shown = now?.key;
    return set((at) => (at && at.key === shown ? step(at) : undefined));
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
      changed();
    },
    writer: () => (now?.kept ? { name: now.name, key: now.key, privateKey: now.privateKey } : undefined),
    actions: {
      create: async (typed) => {
        const name = nameIn(typed);
        if (!name) return false;
        const privateKey = newPrivateKey();
        const key = await publicKeyOf(privateKey);
        // A key that was made before, but not confirmed, only gets the new name.
        return (await set((at) => (at?.kept ? undefined : { ...(at ?? { key, privateKey }), name, kept: false }))) && save();
      },
      save,
      confirm: () => setThis((at) => ({ ...at, kept: true })),
      restore: async (file) => {
        const found = readKeyFile(file);
        if (!found) return false;
        const { privateKey } = found;
        const next = { name: nameIn(found.name) || 'Reader', key: await publicKeyOf(privateKey), privateKey, kept: true };
        // Whoever has the file can always have this one back, but not one that was never saved.
        return set((at) => (at?.kept && at.privateKey !== privateKey ? undefined : next));
      },
      rename: async (typed) => {
        const name = nameIn(typed);
        return !!name && setThis((at) => ({ ...at, name }));
      },
      // It may be gone already, and then that is fine too.
      remove: async () => {
        const shown = now?.key;
        return set((at) => (at && at.key !== shown ? undefined : null));
      },
    },
  };
}
