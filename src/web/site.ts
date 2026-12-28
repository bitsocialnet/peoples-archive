// The website as something the reader can keep: a copy that opens without a
// connection, and a zip that anyone can put online again.
import { BUILT_IN, readManifest } from '../../catalogue/format.ts';
import { zip } from '../lib/zip.ts';
import type { Packed } from '../lib/zip.ts';
import { cached, forgetOthers } from './cached.ts';
import { keepSetting, setting } from './saved.ts';

// Relative to the page, so the site also works from a folder.
const at = (path: string) => new URL(path, document.baseURI).href;
const catalogue = at('catalogue/');
// A site that is gone can take long to say so.
const PATIENCE = 5000;

export type Included = { manifest: string; base: string };
const isManifest = (text: string) => {
  try {
    return !!readManifest(text);
  } catch {
    return false;
  }
};
// Every file of the list that comes with the site.
const filesOf = (manifest: string) => {
  const { parts, covers } = readManifest(manifest);
  return [...parts.map((p) => ({ ...p, name: p.sha256 + '.part' })), ...covers.map((c) => ({ ...c, name: c.sha256 + '.covers' }))];
};

// The list that comes with the site, or the last one that did. Whoever takes over
// the address may answer with a page of their own, so only a real list counts.
async function comes(base: string, name: string): Promise<Included | undefined> {
  const [found, kept] = await Promise.all([
    fetch(base + 'manifest.json', { cache: 'no-cache', signal: AbortSignal.timeout(PATIENCE) })
      .then((response) => (response.ok ? response.text() : ''))
      .catch(() => ''),
    setting(name),
  ]);
  const last = kept && isManifest(kept) ? kept : undefined;
  const manifest = isManifest(found) ? found : last;
  return manifest ? { manifest, base } : undefined;
}
const settingOf = (key: string) => (key === BUILT_IN ? 'catalogue' : 'catalogue-' + key);
export const included = (): Promise<Included | undefined> => comes(catalogue, settingOf(BUILT_IN));
// Lists that come with the site and wait until the reader adds them. Their address here is also their key.
const offered = ['gutenberg', 'highlights'];
export async function extras(): Promise<Map<string, Included>> {
  const found = await Promise.all(offered.map(async (key) => [key, await comes(`${catalogue}${key}/`, settingOf(key))] as const));
  return new Map(found.flatMap(([key, list]) => (list ? [[key, list] as const] : [])));
}
// Called for a list once some of its own books have arrived. Until then, the last one is worth more.
export async function remember(key: string, lists: ReadonlyMap<string, Included>): Promise<void> {
  const list = lists.get(key);
  if (!list) return;
  const last = await setting(settingOf(key));
  await keepSetting(settingOf(key), list.manifest).catch(() => {});
  if (last !== list.manifest) return;
  // Once the current list has been used, older ones only take up space. Another list may still need its last one.
  const needed = await Promise.all(
    [...lists].map(async ([other, { manifest, base }]) => {
      const kept = await setting(settingOf(other));
      return [manifest, ...(kept && isManifest(kept) ? [kept] : [])].flatMap((text) => filesOf(text).map(({ name }) => base + name));
    }),
  );
  await forgetOthers(new Set(needed.flat())).catch(() => {});
}

// Keeps the app itself. The browser looks for a new version each time it opens.
export function keepApp(): void {
  if (import.meta.env.PROD) void navigator.serviceWorker?.register(at('service.js'), { updateViaCache: 'none' }).catch(() => {});
}
// Whether the app would open without its website.
export async function isKept(): Promise<boolean> {
  if (!navigator.serviceWorker) return false;
  const late = new Promise<false>((done) => setTimeout(() => done(false), 30_000));
  return !!(await Promise.race([navigator.serviceWorker.ready, late]));
}

const read = async (path: string): Promise<Uint8Array<ArrayBuffer>> => {
  const response = await fetch(at(path === 'index.html' ? '.' : path));
  if (!response.ok) throw Error('network');
  return new Uint8Array(await response.arrayBuffer());
};
const FOLDER = 'peoples-archive/';
async function program(): Promise<Packed[]> {
  const list = await read('files.json');
  const { files } = JSON.parse(new TextDecoder().decode(list)) as { files: string[] };
  const packed = await Promise.all(files.map(async (path) => ({ path: FOLDER + path, data: await read(path) })));
  // A new version can arrive in the middle. Files of two versions don't work together.
  const after = await read('files.json');
  return after.length === list.length && after.every((byte, i) => byte === list[i]) ? packed : program();
}
export async function packSite(list: Included | undefined, others: ReadonlyMap<string, Included>, report: (done: number, total: number) => void): Promise<Blob> {
  const packed = await program();
  const lists = [...(list ? [list] : []), ...others.values()].map(({ manifest, base }) => ({
    manifest,
    base,
    folder: FOLDER + 'catalogue/' + base.slice(catalogue.length),
  }));
  const files = lists.flatMap(({ manifest, base, folder }) => filesOf(manifest).map((file) => ({ ...file, base, folder })));
  for (const { manifest, folder } of lists) packed.push({ path: folder + 'manifest.json', data: new TextEncoder().encode(manifest) });
  const total = files.reduce((n, { bytes }) => n + bytes, 0);
  let done = 0;
  for (const file of files) {
    report(done, total);
    packed.push({ path: file.folder + file.name, data: new Uint8Array(await cached(file.base + file.name, file)) });
    done += file.bytes;
  }
  return zip(packed);
}
