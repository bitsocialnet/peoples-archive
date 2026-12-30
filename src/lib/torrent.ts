// Reads a torrent. A list names each one by its v1 ID, the SHA-1 of the part
// called "info". That part lists every file with its size, and the SHA-1 of
// every piece. So once the ID matches, any piece can be checked, whoever sent it.
// The torrents that archive.org makes also have the SHA-1 of every file.
import { endingOf, toHex } from '../../catalogue/format.ts';
import type { Book, Format } from '../../catalogue/format.ts';

export type Bytes = Uint8Array<ArrayBuffer>;
export type TorrentFile = { path: string; offset: number; bytes: number; sha1: string };
// Padding between files is left out of `files`, but counts in `total`.
export type Torrent = {
  name: string;
  btih: string;
  single: boolean;
  closed: boolean;
  info: Bytes;
  pieceLength: number;
  pieces: Bytes;
  total: number;
  files: TorrentFile[];
};
type Named = Pick<Book, 'id' | 'btih' | 'files'>;

export const MAX_TORRENT = 4 * 1024 * 1024;
const MAX_TEXT = 64 * 1024 * 1024;

type Value = number | Bytes | Value[] | Map<string, Value>;
const text = new TextDecoder();

// Bencoding: i42e, 4:spam, l…e and d…e. `spans` notes where each value of the outer dictionary is.
class Decoder {
  readonly spans = new Map<string, [number, number]>();
  private at = 0;
  private readonly data: Bytes;
  constructor(data: Bytes) {
    this.data = data;
  }
  private number(end: string): number {
    const start = this.at;
    const stop = this.data.indexOf(end.charCodeAt(0), start);
    const digits = stop < 0 || stop - start > 16 ? '' : text.decode(this.data.subarray(start, stop));
    if (!/^(?:0|-?[1-9]\d*)$/.test(digits)) throw Error('integrity');
    this.at = stop + 1;
    return Number(digits);
  }
  private string(): Bytes {
    const length = this.number(':');
    const start = this.at;
    if (length < 0 || start + length > this.data.length) throw Error('integrity');
    this.at += length;
    return this.data.subarray(start, this.at);
  }
  value(depth = 0): Value {
    const kind = String.fromCharCode(this.data[this.at] ?? 0);
    if (depth > 8) throw Error('integrity');
    if (!'ild'.includes(kind)) return this.string();
    this.at++;
    if (kind === 'i') return this.number('e');
    const list: Value[] = [];
    const entries = new Map<string, Value>();
    while (this.data[this.at] !== 0x65) {
      if (this.at >= this.data.length) throw Error('integrity');
      if (kind === 'l') list.push(this.value(depth + 1));
      else {
        const key = text.decode(this.string());
        const start = this.at;
        entries.set(key, this.value(depth + 1));
        if (!depth) this.spans.set(key, [start, this.at]);
      }
    }
    this.at++;
    return kind === 'l' ? list : entries;
  }
}

export const sha1 = async (data: Bytes): Promise<string> => toHex(new Uint8Array(await crypto.subtle.digest('SHA-1', data)));
const isCount = (v: Value | undefined): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const isBytes = (v: Value | undefined): v is Bytes => v instanceof Uint8Array;

const isName = (part: string) => part !== '' && part !== '.' && part !== '..' && !/[/\\\p{Cc}]/u.test(part);
export async function openTorrent(raw: Bytes): Promise<Torrent> {
  const decoder = new Decoder(raw);
  const outer = raw.length > MAX_TORRENT ? undefined : decoder.value();
  const info = outer instanceof Map ? outer.get('info') : undefined;
  const span = decoder.spans.get('info');
  if (!(info instanceof Map) || !span) throw Error('integrity');
  const exact = raw.slice(...span);
  const [title, pieceLength, pieces, length] = ['name', 'piece length', 'pieces', 'length'].map((key) => info.get(key));
  if (!isBytes(title) || !isCount(pieceLength) || !pieceLength || !isBytes(pieces)) throw Error('integrity');
  const name = text.decode(title);
  const single = isCount(length);
  const listed = single ? [new Map<string, Value>([...info, ['path', [title]]])] : info.get('files');
  if (!Array.isArray(listed) || !isName(name)) throw Error('integrity');
  let total = 0;
  const files = listed.flatMap((entry): TorrentFile[] => {
    const [path, bytes, digest, attributes] = entry instanceof Map ? ['path', 'length', 'sha1', 'attr'].map((key) => entry.get(key)) : [];
    if (!Array.isArray(path) || !path.length || !path.every(isBytes) || !isCount(bytes)) throw Error('integrity');
    const parts = path.map((part) => text.decode(part));
    if (!parts.every(isName)) throw Error('integrity');
    const offset = total;
    total += bytes;
    if (isBytes(attributes) && text.decode(attributes).includes('p')) return [];
    return [{ path: parts.join('/'), offset, bytes, sha1: isBytes(digest) ? text.decode(digest).toLowerCase() : '' }];
  });
  if (pieces.length !== Math.ceil(total / pieceLength) * 20) throw Error('integrity');
  return { name, btih: await sha1(exact), single, closed: info.get('private') === 1, info: exact, pieceLength, pieces, total, files };
}
// The torrent of one book, and no other.
export async function readTorrent(raw: Bytes, { id, btih, files }: Named): Promise<Torrent> {
  const torrent = await openTorrent(raw);
  if (torrent.btih !== btih) throw Error('changed');
  if (!files && torrent.name !== id) throw Error('integrity');
  return torrent;
}

// The v1 ID in a magnet link, in either way of writing it. That is all such a link says for certain.
export function btihIn(link: string): string | undefined {
  const named = URL.canParse(link) ? new URL(link).searchParams.getAll('xt') : [];
  for (const topic of named) {
    const [, id] = /^urn:btih:([a-f0-9]{40}|[a-z2-7]{32})$/i.exec(topic) ?? [];
    if (id?.length === 40) return id.toLowerCase();
    if (!id) continue;
    const bits = [...id.toUpperCase()].map((letter) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(letter).toString(2).padStart(5, '0')).join('');
    return toHex(Uint8Array.from({ length: 20 }, (_, i) => parseInt(bits.slice(i * 8, i * 8 + 8), 2)));
  }
  return undefined;
}

// The archive also makes small pictures of every item.
const isThumbnail = (path: string) => /__ia_thumb\.jpg$|_itemimage\.\w+$|_spectrogram\.png$|_thumb\.jpg$|\.thumbs\//.test(path);
// Gutenberg's books at archive.org keep Gutenberg's own names: 1342-0.txt is in
// UTF-8, 1342-8.txt is the same text for older computers, and 1342.txt has no accents.
const isGutenberg = (id: string) => /\d{5}gut$/.test(id);
const textRank = (path: string) => (path.endsWith('-0.txt') ? 2 : path.endsWith('-8.txt') ? 1 : 0);
const largest: Partial<Record<Format, number>> = { text: MAX_TEXT };
// The file that holds a format. A list names it, unless archive.org made the torrent.
// Then it is the one named after the item. The same choice as in desktop/python/public.py.
export function fileOf(torrent: Torrent, { id, files }: Named, format: Format): TorrentFile {
  const listed = files?.find((f) => f.format === format);
  const typed = !files && isGutenberg(id) && format === 'text';
  // The texts that archive.org makes are the only files whose names end in an unusual way.
  const ending = (path: string) => (format === 'text' && !typed ? ['_djvu.txt'].find((e) => path.toLowerCase().endsWith(e)) : endingOf(format, path));
  const isMain = (path: string) => path.toLowerCase().startsWith(id.toLowerCase()) && path.length === id.length + (ending(path)?.length ?? 0);
  const poor = (path: string) => /_(?:bw|text)\.pdf$/.test(path);
  const found = files
    ? torrent.files.filter((f) => pathIn(torrent, f) === listed?.path && f.bytes === listed.bytes)
    : torrent.files.filter((f) => ending(f.path) && !isThumbnail(f.path) && !/_(?:encrypted|lcp)\.\w+$/.test(f.path) && f.bytes && !(typed && f.path.includes('/')));
  if (typed) found.sort((a, b) => textRank(b.path) - textRank(a.path) || b.bytes - a.bytes);
  else found.sort((a, b) => Number(isMain(b.path)) - Number(isMain(a.path)) || Number(poor(a.path)) - Number(poor(b.path)) || b.bytes - a.bytes);
  if (!found.length) throw Error('format');
  if (found[0].bytes > (largest[format] ?? Infinity)) throw Error('size');
  return found[0];
}
// Where BitTorrent programs save a file, which is how lists name it.
export const pathIn = ({ name, single }: Torrent, { path }: TorrentFile): string => (single ? path : `${name}/${path}`);

// The torrent alone, without the trackers and web addresses that came with it.
export function bare({ info }: Torrent): Bytes {
  const [start, end] = [new TextEncoder().encode('d4:info'), new TextEncoder().encode('e')];
  const whole = new Uint8Array(start.length + info.length + end.length);
  whole.set(start);
  whole.set(info, start.length);
  whole.set(end, start.length + info.length);
  return whole;
}

export type Span = { piece: number; start: number; end: number };
// The pieces that hold a file, and the bytes of the torrent that each one covers.
export function piecesOf({ pieceLength, total }: Torrent, { offset, bytes }: TorrentFile): Span[] {
  const first = Math.floor(offset / pieceLength);
  const last = Math.floor((offset + bytes - 1) / pieceLength);
  return Array.from({ length: last - first + 1 }, (_, i) => {
    const start = (first + i) * pieceLength;
    return { piece: first + i, start, end: Math.min(start + pieceLength, total) };
  });
}
// Pieces at either end usually hold bytes of the files next to this one.
export const isShared = ({ start, end }: Span, { offset, bytes }: TorrentFile): boolean => start < offset || end > offset + bytes;
