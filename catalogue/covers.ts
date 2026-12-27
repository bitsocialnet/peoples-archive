// Pictures of covers. A book that the Internet Archive scanned shows the archive's
// own picture, straight from its address. No picture is copied into this project.
//
// An indexer can add pictures for books from other torrents: small covers for
// books that stand next to each other in the list, in one file.
// A page of results then needs one request, to a place that serves the list
// anyway, and nobody else learns which books are on the screen.
//
//   4 bytes    length of the next part, little-endian
//   JSON       the size of each cover, in order. 0 where a book has none
//   images     one after the other: WebP, JPEG or PNG
import type { Pack } from './format.ts';

type Bytes = Uint8Array<ArrayBuffer>;
const starts: [type: string, at: number, bytes: number[]][] = [
  ['image/jpeg', 0, [0xff, 0xd8, 0xff]],
  ['image/webp', 8, [0x57, 0x45, 0x42, 0x50]],
  ['image/png', 0, [0x89, 0x50, 0x4e, 0x47]],
  ['image/gif', 0, [0x47, 0x49, 0x46, 0x38]],
];
// Only plain pictures. An SVG, for example, could hold much more than one.
export const imageType = (data: Uint8Array): string | undefined => starts.find(([, at, bytes]) => bytes.every((b, i) => data[at + i] === b))?.[0];

// Many scans start with a notice by Google or an empty page, and not with a cover.
// Both are almost white, and say less than a cover that the app draws.
export const SAMPLE = 24;
export function isWhitePage(pixels: Uint8ClampedArray): boolean {
  let white = 0;
  for (let i = 0; i < pixels.length; i += 4) if (Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) > 225) white++;
  return white > (pixels.length / 4) * 0.75;
}
// Where the archive has a picture of the first page of a book it scanned. Google's
// own scans have names like "emma00austgoog", and always start with the notice.
// Books from other torrents are named by the torrent's ID.
export const pictureAt = (id: string): string | undefined =>
  /^[A-Za-z0-9][\w.-]{0,99}$/.test(id) && !id.includes('..') && !/^[a-f0-9]{40}(?:\.|$)|goog$/.test(id) ? `https://archive.org/cors/${id}/__ia_thumb.jpg` : undefined;

export function encodePack(covers: readonly (Uint8Array | undefined)[]): Bytes {
  const sizes = new TextEncoder().encode(JSON.stringify(covers.map((c) => c?.length ?? 0)));
  const whole = new Uint8Array(4 + sizes.length + covers.reduce((n, c) => n + (c?.length ?? 0), 0));
  new DataView(whole.buffer).setUint32(0, sizes.length, true);
  whole.set(sizes, 4);
  let at = 4 + sizes.length;
  for (const cover of covers) {
    whole.set(cover ?? [], at);
    at += cover?.length ?? 0;
  }
  return whole;
}

// `data` must already match the digest in the manifest.
export function decodePack(data: Bytes, { count }: Pick<Pack, 'count'>): (Bytes | undefined)[] {
  const length = data.length > 4 ? new DataView(data.buffer, data.byteOffset).getUint32(0, true) : 0;
  const sizes: unknown = length && 4 + length <= data.length ? JSON.parse(new TextDecoder().decode(data.subarray(4, 4 + length))) : undefined;
  if (!Array.isArray(sizes) || sizes.length !== count || !sizes.every((n) => Number.isSafeInteger(n) && n >= 0)) throw Error('Invalid covers');
  let at = 4 + length;
  if (at + (sizes as number[]).reduce((n, size) => n + size, 0) !== data.length) throw Error('Invalid covers');
  return (sizes as number[]).map((size) => {
    const image = data.slice(at, (at += size));
    return imageType(image) ? image : undefined;
  });
}
export const packFor = (covers: readonly Pack[], n: number): Pack | undefined => covers.find(({ first, count }) => n >= first && n < first + count);
