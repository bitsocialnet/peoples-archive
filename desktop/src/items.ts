// Books saved from the public network. Each has its own folder, named after
// its torrent, with the file list, the chosen files and a receipt:
//
//   items/<torrent ID>/receipt.json
//                      metadata.torrent
//                      <the torrent’s name>/<file>
//
// A torrent from another indexer can hold several books. Then the folder is
// named after the book’s ID, which is the torrent ID with a number.
import { createHash } from 'node:crypto';
import { constants, cpSync, createReadStream, existsSync, lstatSync, mkdtempSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { bookOnly, endings, isFormat, validBook } from '../../catalogue/format.ts';
import type { Book, Format } from '../../catalogue/format.ts';
import type { SavedFile, SavedFiles } from '../../src/bridge.ts';
import { MAX_TORRENT, readTorrent } from '../../src/lib/torrent.ts';
import type { Torrent } from '../../src/lib/torrent.ts';
import { ensure, job, regular } from './library.ts';
import type { Report } from './library.ts';

// `lists` are the lists that had the book when it was saved.
type Saved = { book: Book; files: SavedFiles; lists?: string[]; folder: string };
const formatsOf = (files: SavedFiles) => Object.keys(files).filter(isFormat);
const folderOf = ({ id, btih, files }: Book) => (files ? id : btih);
const listedPath = ({ files }: Book, format: Format) => files?.find((f) => f.format === format)?.path;
// What the worker needs to find each format: the path in the list, if there is one.
const wanted = (book: Book, formats: Format[]) => Object.fromEntries(formats.map((f) => [f, listedPath(book, f) ?? null]));
// On a Mac this shares the data on disk until either copy changes.
const clone = (from: string, to: string) => cpSync(from, to, { recursive: true, mode: constants.COPYFILE_FICLONE });
const count = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;

export function safePath(book: Book, format: Format, path: unknown): path is string {
  if (typeof path !== 'string' || path.length > 600) return false;
  // The list’s own paths were checked when it was read.
  if (book.files) return path === listedPath(book, format);
  const parts = path.split('/');
  return (
    parts.length >= 2 &&
    parts[0] === book.id &&
    parts.every((p) => p && p !== '.' && p !== '..' && !/[\\\p{Cc}]/u.test(p)) &&
    path.toLowerCase().endsWith(endings[format])
  );
}
function checkFile(folder: string, book: Book, format: Format, file: SavedFile) {
  if (!safePath(book, format, file.path) || !count(file.bytes) || !/^[a-f0-9]{64}$/.test(file.sha256)) throw Error('integrity');
  const stat = lstatSync(join(folder, file.path));
  if (!stat.isFile() || stat.size !== file.bytes) throw Error('integrity');
}

export class Items {
  readonly saved = new Map<string, Saved>();
  damaged = 0;
  private readonly home: string;
  private readonly root: string;
  private readonly runtime: string;

  constructor(home: string, runtime: string) {
    this.home = home;
    this.root = join(home, 'items');
    this.runtime = runtime;
  }

  load(): void {
    if (!existsSync(this.root)) return;
    for (const entry of readdirSync(this.root, { withFileTypes: true })) {
      if (!entry.isDirectory() || !/^[a-f0-9]{40}(?:\.[1-9]\d{0,4})?$/.test(entry.name)) continue;
      const folder = join(this.root, entry.name);
      try {
        const { book, files, lists } = JSON.parse(regular(join(folder, 'receipt.json'), 64 * 1024).toString('utf8')) as Omit<Saved, 'folder'>;
        if (!validBook(book) || folderOf(book) !== entry.name || !Object.keys(files).length) throw Error('Invalid receipt');
        for (const [format, file] of Object.entries(files)) {
          if (!isFormat(format)) throw Error('Invalid receipt');
          checkFile(folder, book, format, file);
        }
        this.saved.set(book.id, { book, files, lists, folder });
      } catch {
        this.damaged++;
      }
    }
  }

  rows(): Omit<Saved, 'folder'>[] {
    return [...this.saved.values()].map(({ book, files, lists }) => ({ book, files, lists }));
  }

  // Sizes are checked when the app starts. The bytes are checked on each use.
  async open(id: string, format: Format): Promise<string> {
    const saved = this.saved.get(id);
    const file = saved?.files[format];
    if (!saved || !file) throw Error('Unknown book');
    checkFile(saved.folder, saved.book, format, file);
    const path = join(saved.folder, file.path);
    const hash = createHash('sha256');
    for await (const block of createReadStream(path)) hash.update(block);
    if (hash.digest('hex') !== file.sha256) throw Error('integrity');
    return path;
  }

  // The torrent of a saved book, with the size of every file in it.
  async torrent(id: string): Promise<Torrent> {
    const saved = this.saved.get(id);
    if (!saved) throw Error('Unknown book');
    return readTorrent(new Uint8Array(regular(join(saved.folder, 'metadata.torrent'), MAX_TORRENT)), saved.book);
  }

  async download(book: Book, lists: string[] | undefined, format: Format, trackers: string[], report: Report, signal: AbortSignal) {
    if (!validBook(book) || !book.formats.includes(format)) throw Error('integrity');
    const known = this.saved.get(book.id);
    if (known?.files[format]) throw Error('Unavailable');
    const same = known?.book.btih === book.btih ? known : undefined;
    const stage = mkdtempSync(join(ensure(this.home), '.receive-'));
    try {
      const folder = join(stage, 'item');
      if (same) clone(same.folder, folder);
      else ensure(folder);
      const { path, bytes, sha256, archive, readers } = await job(
        this.runtime,
        'public.py',
        folder,
        { action: 'fetch', book: { id: book.id, btih: book.btih }, files: wanted(book, [format]), trackers },
        { idle: 120000, report, signal },
      );
      signal.throwIfAborted();
      if (typeof path !== 'string' || typeof sha256 !== 'string' || !count(bytes) || !count(archive) || !count(readers)) throw Error('integrity');
      const file: SavedFile = { path, bytes, sha256, archive, readers };
      checkFile(folder, book, format, file);
      const record = bookOnly(book);
      const files: SavedFiles = { ...same?.files, [format]: file };
      const receipt = join(folder, 'receipt.json');
      rmSync(receipt, { force: true });
      writeFileSync(receipt, JSON.stringify({ book: record, files, lists }), { mode: 0o600, flag: 'wx' });
      const destination = join(ensure(this.root), folderOf(book));
      // Whatever was there stays until the new folder is complete.
      if (existsSync(destination)) renameSync(destination, join(stage, 'previous'));
      renameSync(folder, destination);
      this.saved.set(book.id, { book: record, files, lists, folder: destination });
      return { bytes, archive, readers };
    } finally {
      rmSync(stage, { recursive: true, force: true });
    }
  }

  // Share a clone, so nothing BitTorrent does can change the saved copy.
  async share(id: string, trackers: string[], report: Report, signal: AbortSignal) {
    const saved = this.saved.get(id);
    if (!saved) throw Error('Unknown book');
    const formats = formatsOf(saved.files);
    for (const format of formats) await this.open(id, format);
    const stage = mkdtempSync(join(this.home, '.seed-'));
    try {
      const folder = join(stage, 'item');
      clone(saved.folder, folder);
      const { uploaded } = await job(
        this.runtime,
        'public.py',
        folder,
        {
          action: 'share',
          book: { id: saved.book.id, btih: saved.book.btih },
          files: wanted(saved.book, formats),
          trackers,
        },
        { limit: 86400000, report, signal },
      );
      if (!count(uploaded)) throw Error('worker');
      return { uploaded };
    } finally {
      rmSync(stage, { recursive: true, force: true });
    }
  }
}
