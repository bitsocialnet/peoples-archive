// The website that comes with the app, put together in a folder of the reader's choice.
import { cp, mkdir, readdir } from 'node:fs/promises';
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
    await mkdir(list);
    // The same names as in vite.config.ts.
    for (const file of await readdir(catalogue)) await cp(join(catalogue, file), join(list, file.replace(/\.json\.gz$/, '.part')));
  }
  return folder;
}
