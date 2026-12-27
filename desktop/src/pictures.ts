// Covers that were shown before, as plain files. The oldest go first.
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const MAX_PICTURES = 10_000;
type Bytes = Uint8Array<ArrayBuffer>;
export function pictures(folder: string): { get: (id: string) => Promise<Bytes | undefined>; put: (id: string, data: Bytes) => Promise<void> } {
  // An item's name could differ from another only in its capitals, which a Mac's disk ignores.
  const fileFor = (id: string) => join(folder, createHash('sha256').update(id).digest('hex').slice(0, 32));
  return {
    get: async (id) => new Uint8Array(await readFile(fileFor(id))),
    put: async (id, data) => {
      await mkdir(folder, { recursive: true, mode: 0o700 });
      await writeFile(fileFor(id), data, { mode: 0o600 });
      if (Math.random() > 0.01) return;
      const files = await readdir(folder);
      if (files.length <= MAX_PICTURES) return;
      const aged = await Promise.all(files.map(async (name) => ({ name, at: (await stat(join(folder, name))).mtimeMs })));
      aged.sort((a, b) => a.at - b.at);
      for (const { name } of aged.slice(0, files.length - MAX_PICTURES)) await rm(join(folder, name), { force: true });
    },
  };
}
