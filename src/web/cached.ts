// Files that are named by their digest: the parts of the catalogue, and its
// covers. A copy from an earlier visit never goes stale, so it is used first.
import { toHex } from '../../catalogue/format.ts';

type Named = { sha256: string; bytes: number };
// A private window may refuse to store anything.
const open = () => caches.open('catalogue').catch(() => undefined);

export async function cached(url: string, { sha256, bytes }: Named): Promise<ArrayBuffer> {
  const cache = await open();
  const kept = await cache?.match(url);
  const response = kept ?? (await fetch(url));
  if (!response.ok) throw Error('Part unavailable');
  const data = await response.arrayBuffer();
  if (data.byteLength !== bytes || toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', data))) !== sha256) {
    await cache?.delete(url);
    throw Error('Part integrity');
  }
  // Without space, the copy only lasts for this visit.
  if (!kept) await cache?.put(url, new Response(data)).catch(() => {});
  return data;
}
export async function forgetOthers(urls: ReadonlySet<string>): Promise<void> {
  const cache = await open();
  for (const { url } of (await cache?.keys()) ?? []) if (!urls.has(url)) await cache?.delete(url);
}
