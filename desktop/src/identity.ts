// The reader's name, key and account on this Mac, in a file that only their own
// account on this Mac may read. Whoever has it can write as them.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PeopleInfo } from '../../src/bridge.ts';
import { openMe } from '../../talk/me.ts';
import type { Env } from '../../talk/me.ts';

// Before there were accounts, the key was kept next to the profile on this Mac.
function older(people: string): string | undefined {
  try {
    const { own } = JSON.parse(readFileSync(join(people, 'people.json'), 'utf8')) as Pick<PeopleInfo, 'own'>;
    const privateKey = readFileSync(join(people, 'profile.key'), 'utf8');
    return own ? JSON.stringify({ name: own.name, key: own.key, privateKey, kept: true, backedUp: false }) : undefined;
  } catch {
    return undefined;
  }
}
export function openIdentity(folder: string, people: string, env: Omit<Env, 'saved' | 'change'>): ReturnType<typeof openMe> {
  const file = join(folder, 'me.json');
  const write = (text: string) => {
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    writeFileSync(file + '.new', text, { mode: 0o600 });
    renameSync(file + '.new', file);
    return text;
  };
  let saved = existsSync(file) ? readFileSync(file, 'utf8') : undefined;
  if (saved === undefined) {
    saved = older(people);
    if (saved) {
      write(saved);
      rmSync(join(people, 'profile.key'), { force: true });
    }
  }
  return openMe({
    ...env,
    saved,
    change: (next) => {
      saved = write(next(saved));
      return Promise.resolve(saved);
    },
  });
}
