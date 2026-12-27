// Books saved from the public network. Each has its own folder, named after
// its torrent, with the file list, the chosen files and a receipt:
//
//   items/<torrent ID>/receipt.json
//                      metadata.torrent
//                      <archive.org item>/<file>
import { createHash } from 'node:crypto';
import { constants, cpSync, createReadStream, existsSync, lstatSync, mkdtempSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { bookOnly, isBtih, validBook } from '../../catalogue/format.ts';
import type { Book } from '../../catalogue/format.ts';
import type { Kind, SavedFile, SavedFiles } from '../../src/bridge.ts';
import { readerTrackers } from '../../src/lib/network.ts';
import { ensure, job, regular } from './library.ts';
import type { Report } from './library.ts';

const kinds: Record<Kind, string> = { pdf: '.pdf', text: '.txt' };
export const isKind = (v: unknown): v is Kind => typeof v === 'string' && Object.hasOwn(kinds, v);
// `lists` are the lists that had the book when it was saved.
type Saved = { book: Book; files: SavedFiles; lists?: string[]; folder: string };
const kindsOf = (files: SavedFiles) => Object.keys(files).filter(isKind);
// On a Mac this shares the data on disk until either copy changes.
const clone = (from: string, to: string) => cpSync(from, to, { recursive: true, mode: constants.COPYFILE_FICLONE });
const count = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;

export function safePath(book: Book, kind: Kind, path: unknown): path is string {
  if (typeof path !== 'string' || path.length > 600) return false;
  const parts = path.split('/');
  return (
    parts.length >= 2 && parts[0] === book.id && parts.every((p) => p && p !== '.' && p !== '..' && !/[\\\p{Cc}]/u.test(p)) && path.toLowerCase().endsWith(kinds[kind])
  );
}
function checkFile(folder: string, book: Book, kind: Kind, file: SavedFile) {
  if (!safePath(book, kind, file.path) || !count(file.bytes) || !/^[a-f0-9]{64}$/.test(file.sha256)) throw Error('integrity');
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
      if (!entry.isDirectory() || !isBtih(entry.name)) continue;
      const folder = join(this.root, entry.name);
      try {
        const { book, files, lists } = JSON.parse(regular(join(folder, 'receipt.json'), 64 * 1024).toString('utf8')) as Omit<Saved, 'folder'>;
        if (!validBook(book) || book.btih !== entry.name || !Object.keys(files).length) throw Error('Invalid receipt');
        for (const [kind, file] of Object.entries(files)) {
          if (!isKind(kind)) throw Error('Invalid receipt');
          checkFile(folder, book, kind, file);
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
  async open(id: string, kind: Kind): Promise<string> {
    const saved = this.saved.get(id);
    const file = saved?.files[kind];
    if (!saved || !file) throw Error('Unknown book');
    checkFile(saved.folder, saved.book, kind, file);
    const path = join(saved.folder, file.path);
    const hash = createHash('sha256');
    for await (const block of createReadStream(path)) hash.update(block);
    if (hash.digest('hex') !== file.sha256) throw Error('integrity');
    return path;
  }

  async download(book: Book, lists: string[] | undefined, kind: Kind, report: Report, signal: AbortSignal) {
    if (!validBook(book) || !isKind(kind)) throw Error('integrity');
    const known = this.saved.get(book.id);
    if (known?.files[kind]) throw Error('Unavailable');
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
        { action: 'fetch', book: { id: book.id, btih: book.btih }, kinds: [kind], trackers: readerTrackers },
        { idle: 120000, report, signal },
      );
      signal.throwIfAborted();
      if (typeof path !== 'string' || typeof sha256 !== 'string' || !count(bytes) || !count(archive) || !count(readers)) throw Error('integrity');
      const file: SavedFile = { path, bytes, sha256, archive, readers };
      checkFile(folder, book, kind, file);
      const record = bookOnly(book);
      const files: SavedFiles = { ...same?.files, [kind]: file };
      const receipt = join(folder, 'receipt.json');
      rmSync(receipt, { force: true });
      writeFileSync(receipt, JSON.stringify({ book: record, files, lists }), { mode: 0o600, flag: 'wx' });
      const destination = join(ensure(this.root), book.btih);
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
  async share(id: string, report: Report, signal: AbortSignal) {
    const saved = this.saved.get(id);
    if (!saved) throw Error('Unknown book');
    for (const kind of kindsOf(saved.files)) await this.open(id, kind);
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
          kinds: kindsOf(saved.files),
          trackers: readerTrackers,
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
