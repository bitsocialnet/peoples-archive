// Reads the torrent that archive.org makes for each item. The catalogue names a
// torrent by its v1 ID, the SHA-1 of the part called "info". That part lists
// every file with its size and SHA-1, and the SHA-1 of every piece. So once the
// ID matches, any file or piece can be checked, whoever sent it.
import { toHex } from '../../catalogue/format.ts';

export type Bytes = Uint8Array<ArrayBuffer>;
export type TorrentFile = { path: string; offset: number; bytes: number; sha1: string };
export type Torrent = { info: Bytes; pieceLength: number; pieces: Bytes; total: number; files: TorrentFile[] };
type Named = { id: string; btih: string };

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

export async function readTorrent(raw: Bytes, book: Named): Promise<Torrent> {
  const decoder = new Decoder(raw);
  const outer = raw.length > MAX_TORRENT ? undefined : decoder.value();
  const info = outer instanceof Map ? outer.get('info') : undefined;
  const span = decoder.spans.get('info');
  if (!(info instanceof Map) || !span) throw Error('integrity');
  const exact = raw.slice(...span);
  if ((await sha1(exact)) !== book.btih) throw Error('changed');
  const [name, pieceLength, pieces, listed] = ['name', 'piece length', 'pieces', 'files'].map((key) => info.get(key));
  if (!isBytes(name) || text.decode(name) !== book.id || !isCount(pieceLength) || !pieceLength || !isBytes(pieces) || !Array.isArray(listed)) throw Error('integrity');
  let total = 0;
  const files = listed.map((entry): TorrentFile => {
    const [path, bytes, digest] = entry instanceof Map ? ['path', 'length', 'sha1'].map((key) => entry.get(key)) : [];
    if (!Array.isArray(path) || !path.length || !path.every(isBytes) || !isCount(bytes)) throw Error('integrity');
    const parts = path.map((part) => text.decode(part));
    if (parts.some((part) => !part || part === '.' || part === '..' || /[/\\\p{Cc}]/u.test(part))) throw Error('integrity');
    const offset = total;
    total += bytes;
    return { path: parts.join('/'), offset, bytes, sha1: isBytes(digest) ? text.decode(digest).toLowerCase() : '' };
  });
  if (pieces.length !== Math.ceil(total / pieceLength) * 20) throw Error('integrity');
  return { info: exact, pieceLength, pieces, total, files };
}

// The same choice as in desktop/python/public.py.
export function textFile({ files }: Torrent, { id }: Named): TorrentFile {
  const exact = `${id}_djvu.txt`;
  const texts = files.filter((f) => f.path.toLowerCase().endsWith('_djvu.txt') && f.bytes);
  texts.sort((a, b) => Number(b.path === exact) - Number(a.path === exact) || b.bytes - a.bytes);
  if (!texts.length) throw Error('format');
  if (texts[0].bytes > MAX_TEXT) throw Error('size');
  return texts[0];
}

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
