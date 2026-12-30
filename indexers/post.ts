// How an indexer announces a list: a signed post in a Bitsocial community.
//
// The post holds a short list itself, so its publisher needs no server at all.
// A longer one is named by its digest, with the places to get it from.
// Whoever serves the list cannot change it without the digest giving that away.
import { MAX_MANIFEST, MAX_PART_BYTES, SCHEMA, isCid, readManifest, toHex } from '../catalogue/format.ts';
import type { Manifest, Pack } from '../catalogue/format.ts';

export const POST = 'peoples-archive/index/2';
// Communities refuse posts over 40 KB. The signature and the title need some of that.
export const MAX_POST = 36_000;
const MAX_PLACES = 8;

type Named = { schema: typeof POST; name: string; about: string; created: string; count: number };
export type Post = Named & ({ list: string; sha256?: undefined; bytes?: undefined; at?: undefined } | { sha256: string; bytes: number; at: string[]; list?: undefined });

type Bytes = Uint8Array<ArrayBuffer>;
export const toBase64 = (data: Uint8Array): string => {
  let text = '';
  for (let i = 0; i < data.length; i += 8192) text += String.fromCharCode(...data.subarray(i, i + 8192));
  return btoa(text);
};
export const fromBase64 = (text: string): Bytes => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
export const sha256 = async (data: Bytes | string): Promise<string> =>
  toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', typeof data === 'string' ? new TextEncoder().encode(data) : data)));

// A folder on a website, or a manifest on IPFS.
export function isPlace(v: unknown): v is string {
  if (typeof v !== 'string' || v.length > 300) return false;
  if (v.startsWith('ipfs:')) return isCid(v.slice(5));
  const url = URL.canParse(v) ? new URL(v) : undefined;
  return !!url && url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash && url.href === v && v.endsWith('/');
}

export function readPost(content: string): Post {
  const p = (content.length <= MAX_POST ? JSON.parse(content) : null) as Record<string, unknown> | null;
  const fields = p && typeof p === 'object' ? Object.keys(p).sort().join(' ') : '';
  if (!p || p.schema !== POST) throw Error('format');
  const named = { schema: POST, name: p.name, about: p.about, created: p.created, count: p.count } as Named;
  if (fields === 'about count created list name schema' && typeof p.list === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(p.list)) return { ...named, list: p.list };
  const { sha256: digest, bytes, at } = p;
  const isHosted = fields === 'about at bytes count created name schema sha256' && typeof digest === 'string' && /^[a-f0-9]{64}$/.test(digest);
  if (!isHosted || !Number.isSafeInteger(bytes) || Number(bytes) < 1 || Number(bytes) > MAX_MANIFEST) throw Error('format');
  if (!Array.isArray(at) || !at.length || at.length > MAX_PLACES || !at.every(isPlace)) throw Error('format');
  return { ...named, sha256: digest, bytes: Number(bytes), at };
}

// The manifest of a list that the post holds. It says no more than the post does.
export async function manifestOf(post: Post & { list: string }): Promise<string> {
  const data = fromBase64(post.list);
  const { name, about, created, count } = post;
  const parts = [{ sha256: await sha256(data), bytes: data.length, count }];
  return JSON.stringify({ schema: SCHEMA, name, about, created, rights: null, count, parts, covers: [], withdrawn: [] } satisfies Manifest);
}
// The name and the numbers in the post are what people see first, so they must be the list's own.
export function agree(post: Post, text: string): Manifest {
  const manifest = readManifest(text);
  if ((['name', 'about', 'created', 'count'] as const).some((key) => manifest[key] !== post[key])) throw Error('format');
  return manifest;
}

export type Fetching = { text: (cid: string) => Promise<string>; signal?: AbortSignal; fetch?: typeof fetch };
async function fetchBytes(url: string, bytes: number, signal?: AbortSignal, customFetch?: typeof fetch): Promise<Bytes> {
  const limit = AbortSignal.timeout(60_000);
  const fetcher = customFetch ?? fetch;
  const response = await fetcher(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: signal ? AbortSignal.any([signal, limit]) : limit });
  if (!response.ok || !response.body) throw Error('network');
  const data = new Uint8Array(bytes);
  let at = 0;
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (at + value.length > bytes) {
      await reader.cancel();
      throw Error('integrity');
    }
    data.set(value, at);
    at += value.length;
  }
  if (at < bytes) throw Error('integrity');
  return data;
}
// Each place in turn, until one has exactly the right bytes.
async function firstOf(tries: (() => Promise<Bytes>)[], digest: string): Promise<Bytes> {
  let problem = 'network';
  for (const attempt of tries) {
    try {
      const data = await attempt();
      if ((await sha256(data)) === digest) return data;
      problem = 'integrity';
    } catch (error) {
      if (error instanceof Error && error.message === 'integrity') problem = 'integrity';
    }
  }
  throw Error(problem);
}
const folders = (post: Post) => (post.at ?? []).filter((place) => place.startsWith('https:'));

export async function getManifest(post: Post, { text, signal, fetch: customFetch }: Fetching): Promise<string> {
  if (post.list !== undefined) return manifestOf(post);
  const { sha256: digest, bytes, at } = post;
  const tries = at.map(
    (place) => () =>
      place.startsWith('ipfs:') ? text(place.slice(5)).then((t) => new TextEncoder().encode(t)) : fetchBytes(place + 'manifest.json', bytes, signal, customFetch),
  );
  return new TextDecoder('utf-8', { fatal: true }).decode(await firstOf(tries, digest));
}
export async function getPart(post: Post, manifest: Manifest, index: number, { text, signal, fetch: customFetch }: Fetching): Promise<Bytes> {
  const part = manifest.parts.at(index);
  if (!part || part.bytes > MAX_PART_BYTES) throw Error('format');
  const { sha256: digest, bytes, cid } = part;
  if (post.list !== undefined) return firstOf([() => Promise.resolve(fromBase64(post.list))], digest);
  const tries = folders(post).map((base) => () => fetchBytes(`${base}${digest}.part`, bytes, signal, customFetch));
  if (cid) tries.push(async () => fromBase64(await text(cid)));
  return firstOf(tries, digest);
}
export const getPack = (post: Post, pack: Pick<Pack, 'sha256' | 'bytes'>, signal?: AbortSignal, customFetch?: typeof fetch): Promise<Bytes> =>
  firstOf(
    folders(post).map((base) => () => fetchBytes(`${base}${pack.sha256}.covers`, pack.bytes, signal, customFetch)),
    pack.sha256,
  );

// A site doesn’t always say how much it sends, so this counts. Beyond the limit there is no answer.
export async function readUpTo(reply: Response, limit: number): Promise<Uint8Array<ArrayBuffer> | undefined> {
  const reader = reply.body?.getReader();
  const pieces: Uint8Array<ArrayBuffer>[] = [];
  let bytes = 0;
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.length;
    if (bytes > limit) {
      await reader.cancel();
      return undefined;
    }
    pieces.push(value);
  }
  return new Uint8Array(await new Blob(pieces).arrayBuffer());
}
