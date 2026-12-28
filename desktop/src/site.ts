// The website that comes with the app, put together in a folder of the reader's choice.
import { cp, readdir, rename } from 'node:fs/promises';
import { join } from 'node:path';

// `site` is everything but the list of books, which the app keeps once, for itself and for this.
export async function saveSite(site: string, catalogue: string | undefined, into: string): Promise<string> {
  const names = new Set(await readdir(into));
  let name = 'peoples-archive';
  for (let n = 2; names.has(name); n++) name = 'peoples-archive ' + n;
  const folder = join(into, name);
  await cp(site, folder, { recursive: true, errorOnExist: true, force: false });
  if (catalogue) {
    const list = join(folder, 'catalogue');
    // With the lists that the app only suggests, which are in folders of their own.
    await cp(catalogue, list, { recursive: true });
    // The same names as in vite.config.ts.
    for (const file of await readdir(list, { recursive: true }))
      if (file.endsWith('.json.gz')) await rename(join(list, file), join(list, file.replace(/\.json\.gz$/, '.part')));
  }
  return folder;
}
