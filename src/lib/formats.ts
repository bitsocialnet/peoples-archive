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
};

// A web page keeps the whole file in memory while it checks it.
export const WEB_LIMIT = 256 * 1024 * 1024;

// The torrent proves that a file is the one in the list. This only catches a file
// that is not what its name says. The same rules as in desktop/python/public.py.
const latin = new TextDecoder('latin1');
export function looksRight(format: Format, data: Bytes): boolean {
  const start = latin.decode(data.subarray(0, 4096));
  const isZip = start.startsWith('PK\u0003\u0004');
  if (format === 'pdf') return start.slice(0, 1024).includes('%PDF-');
  if (format === 'epub' || format === 'cbz' || format === 'daisy') return isZip;
  // Many programs give a zip file this name, and every comic reader copes.
  if (format === 'cbr') return isZip || start.startsWith('Rar!\u001A\u0007');
  if (format === 'mobi' || format === 'azw3') return start.slice(60, 68) === 'BOOKMOBI';
  if (format === 'djvu') return start.startsWith('AT&TFORM');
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
