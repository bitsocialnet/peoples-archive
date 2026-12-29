// What the app calls each format, how it recognises one, and how large they are.
import { MAX_TORRENT, fileOf, readTorrent } from './torrent.ts';
import type { Bytes, Torrent } from './torrent.ts';
import type { Book, Format } from '../../catalogue/format.ts';

export const formatNames: Record<Format, [short: string, long: string]> = {
  epub: ['EPUB', 'E-book (EPUB)'],
  pdf: ['PDF', 'Pages (PDF)'],
  text: ['Text', 'Plain text'],
  mobi: ['MOBI', 'Kindle (MOBI)'],
  azw3: ['AZW3', 'Kindle (AZW3)'],
  djvu: ['DjVu', 'Scanned pages (DjVu)'],
  cbz: ['CBZ', 'Comic (CBZ)'],
  cbr: ['CBR', 'Comic (CBR)'],
  fb2: ['FB2', 'E-book (FB2)'],
  daisy: ['DAISY', 'For screen readers (DAISY)'],
  mp3: ['MP3', 'Sound (MP3)'],
  flac: ['FLAC', 'Lossless sound (FLAC)'],
  ogg: ['Ogg', 'Sound (Ogg)'],
  m4a: ['M4A', 'Sound (M4A)'],
  wav: ['WAV', 'Lossless sound (WAV)'],
  mp4: ['MP4', 'Video (MP4)'],
  webm: ['WebM', 'Video (WebM)'],
  ogv: ['OGV', 'Video (Ogg)'],
  mkv: ['MKV', 'Video (MKV)'],
  avi: ['AVI', 'Video (AVI)'],
  jpg: ['JPEG', 'Picture (JPEG)'],
  png: ['PNG', 'Picture (PNG)'],
  tiff: ['TIFF', 'Lossless picture (TIFF)'],
  zip: ['ZIP', 'Files (ZIP)'],
  targz: ['TAR.GZ', 'Files (TAR.GZ)'],
  iso: ['ISO', 'Disc image (ISO)'],
  bundle: ['Git bundle', 'Source code (Git bundle)'],
};

// What a browser may be able to play or show in the page.
export const mediaTypes: Partial<Record<Format, string>> = {
  mp3: 'audio/mpeg',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  mp4: 'video/mp4',
  webm: 'video/webm',
  ogv: 'video/ogg',
  jpg: 'image/jpeg',
  png: 'image/png',
};

// A web page keeps the whole file in memory while it checks it.
export const WEB_LIMIT = 256 * 1024 * 1024;

// The torrent proves that a file is the one in the list. This only catches a file
// that is not what its name says. The same rules as in desktop/python/public.py.
const latin = new TextDecoder('latin1');
export function looksRight(format: Format, data: Bytes): boolean {
  const start = latin.decode(data.subarray(0, 4096));
  const begins = (...bytes: number[]) => bytes.every((byte, i) => data[i] === byte);
  const isZip = start.startsWith('PK\u0003\u0004');
  if (format === 'pdf') return start.slice(0, 1024).includes('%PDF-');
  if (format === 'epub' || format === 'cbz' || format === 'daisy') return isZip;
  // Many programs give a zip file this name, and every comic reader copes.
  if (format === 'cbr') return isZip || start.startsWith('Rar!\u001A\u0007');
  if (format === 'mobi' || format === 'azw3') return start.slice(60, 68) === 'BOOKMOBI';
  if (format === 'djvu') return start.startsWith('AT&TFORM');
  if (format === 'mp3') {
    // Some start with a little silence. Then comes a frame, which begins with eleven ones.
    const at = data.findIndex((byte) => byte !== 0);
    return start.startsWith('ID3') || (data[at] === 0xff && (data[at + 1] & 0xe0) === 0xe0);
  }
  if (format === 'flac') return start.startsWith('fLaC') || start.startsWith('ID3');
  if (format === 'ogg' || format === 'ogv') return start.startsWith('OggS');
  if (format === 'wav') return start.startsWith('RIFF') && start.slice(8, 12) === 'WAVE';
  if (format === 'avi') return start.startsWith('RIFF') && start.slice(8, 12) === 'AVI ';
  if (format === 'm4a' || format === 'mp4') return ['ftyp', 'moov', 'mdat', 'free', 'skip', 'wide'].includes(start.slice(4, 8));
  if (format === 'webm' || format === 'mkv') return begins(0x1a, 0x45, 0xdf, 0xa3);
  if (format === 'jpg') return begins(0xff, 0xd8, 0xff);
  if (format === 'png') return begins(0x89, 0x50, 0x4e, 0x47);
  if (format === 'tiff') return begins(0x49, 0x49, 0x2a, 0) || begins(0x4d, 0x4d, 0, 0x2a);
  // An empty one has only its end.
  if (format === 'zip') return isZip || start.startsWith('PK\u0005\u0006');
  if (format === 'targz') return begins(0x1f, 0x8b);
  // A disc image starts with 32 KB that can hold anything.
  if (format === 'iso') return true;
  if (format === 'bundle') return /^# v\d git bundle\n/.test(start);
  return !start.includes('\0');
}

// Gutenberg's older texts are from before UTF-8 was common.
export function textOf(data: Bytes): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    return new TextDecoder('windows-1252').decode(data);
  }
}

type Named = Pick<Book, 'id' | 'btih' | 'files'>;
// `path` is the name of the file at archive.org.
export type Sizes = Partial<Record<Format, { bytes: number; path: string }>>;
export function sizesIn(torrent: Torrent, book: Named, formats: readonly Format[]): Sizes {
  const sizes: Sizes = {};
  for (const format of formats) {
    try {
      const { bytes, path } = fileOf(torrent, book, format);
      sizes[format] = { bytes, path };
    } catch {
      // The archive says that it has this format, but the torrent does not hold it.
    }
  }
  return sizes;
}

// The torrents that archive.org made. They list every file, with its size and its SHA-1.
export class FileLists {
  private readonly known = new Map<string, Promise<Torrent>>();
  private readonly fetch: (url: string, init: RequestInit) => Promise<Response>;
  constructor(fetcher: (url: string, init: RequestInit) => Promise<Response>) {
    this.fetch = fetcher;
  }
  get(book: Named): Promise<Torrent> {
    const known = this.known.get(book.btih) ?? this.load(book);
    this.known.set(book.btih, known);
    known.catch(() => this.known.delete(book.btih));
    if (this.known.size > 40) this.known.delete([...this.known.keys()][0]);
    return known;
  }
  private async load(book: Named): Promise<Torrent> {
    const lost = (error: unknown) => {
      throw Error('network', { cause: error });
    };
    const response = await this.fetch(`https://archive.org/cors/${book.id}/${book.id}_archive.torrent`, {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(45_000),
    }).catch(lost);
    if (response.status === 403 || response.status === 404) throw Error('gone');
    if (!response.ok) throw Error('network');
    if (Number(response.headers.get('content-length') ?? 0) > MAX_TORRENT) throw Error('size');
    return readTorrent(new Uint8Array(await response.arrayBuffer().catch(lost)), book);
  }
}

export const pickFormat = (offered: readonly Format[], preferred: Format): Format | undefined => (offered.includes(preferred) ? preferred : offered[0]);
