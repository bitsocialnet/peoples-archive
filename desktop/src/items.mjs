// Books saved from the public network. Each has its own folder, named after
// its torrent, with the file list, the chosen files and a receipt:
//
//   items/<torrent ID>/receipt.json
//                      metadata.torrent
//                      <archive.org item>/<file>
import { createHash } from 'node:crypto';
import {
  constants,
  cpSync,
  createReadStream,
  existsSync,
  lstatSync,
  mkdtempSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { isBtih, validBook } from '../../catalogue/format.mjs';
import { ensure, job, regular } from './library.mjs';

export const kinds = { pdf: '.pdf', text: '.txt' };
const FIELDS = ['id', 'title', 'author', 'volume', 'year', 'language', 'btih'];
// On a Mac this shares the data on disk until either copy changes.
const clone = (from, to) => cpSync(from, to, { recursive: true, mode: constants.COPYFILE_FICLONE });
const count = (n) => Number.isSafeInteger(n) && n >= 0;

export function safePath(book, kind, path) {
  const parts = typeof path === 'string' && path.length <= 600 ? path.split('/') : [];
  return (
    parts.length >= 2 &&
    parts[0] === book.id &&
    parts.every((p) => p && p !== '.' && p !== '..' && !/[\\\p{Cc}]/u.test(p)) &&
    path.toLowerCase().endsWith(kinds[kind])
  );
}
function checkFile(folder, book, kind, file) {
  if (
    !kinds[kind] ||
    !safePath(book, kind, file.path) ||
    !count(file.bytes) ||
    !/^[a-f0-9]{64}$/.test(file.sha256)
  )
    throw Error('integrity');
  const stat = lstatSync(join(folder, file.path));
  if (!stat.isFile() || stat.size !== file.bytes) throw Error('integrity');
}

export class Items {
  saved = new Map();
  damaged = 0;

  constructor(home, runtime) {
    this.home = home;
    this.root = join(home, 'items');
    this.runtime = runtime;
  }

  load() {
    if (!existsSync(this.root)) return;
    for (const entry of readdirSync(this.root, { withFileTypes: true })) {
      if (!entry.isDirectory() || !isBtih(entry.name)) continue;
      const folder = join(this.root, entry.name);
      try {
        const { book, files } = JSON.parse(regular(join(folder, 'receipt.json'), 64 * 1024));
        if (!validBook(book) || book.btih !== entry.name || !Object.keys(files).length)
          throw Error('Invalid receipt');
        for (const [kind, file] of Object.entries(files)) checkFile(folder, book, kind, file);
        this.saved.set(book.id, { book, files, folder });
      } catch {
        this.damaged++;
      }
    }
  }

  rows() {
    return [...this.saved.values()].map(({ book, files }) => ({ book, files }));
  }

  // Sizes are checked when the app starts. The bytes are checked on each use.
  async open(id, kind) {
    const saved = this.saved.get(id);
    const file = saved?.files[kind];
    if (!file) throw Error('Unknown book');
    checkFile(saved.folder, saved.book, kind, file);
    const path = join(saved.folder, file.path);
    const hash = createHash('sha256');
    for await (const block of createReadStream(path)) hash.update(block);
    if (hash.digest('hex') !== file.sha256) throw Error('integrity');
    return path;
  }

  async download(book, kind, report, signal) {
    if (!validBook(book) || !kinds[kind]) throw Error('integrity');
    const known = this.saved.get(book.id);
    if (known?.files[kind]) throw Error('Unavailable');
    const same = known?.book.btih === book.btih;
    const stage = mkdtempSync(join(ensure(this.home), '.receive-'));
    try {
      const folder = join(stage, 'item');
      if (same) clone(known.folder, folder);
      else ensure(folder);
      const { path, bytes, sha256, archive, readers } = await job(
        this.runtime,
        'public.py',
        folder,
        { action: 'fetch', book: { id: book.id, btih: book.btih }, kinds: [kind] },
        { idle: 120000, report, signal },
      );
      signal.throwIfAborted();
      const file = { path, bytes, sha256, archive, readers };
      if (!count(archive) || !count(readers)) throw Error('integrity');
      checkFile(folder, book, kind, file);
      const record = Object.fromEntries(FIELDS.map((key) => [key, book[key]]));
      const files = { ...(same ? known.files : {}), [kind]: file };
      const receipt = join(folder, 'receipt.json');
      rmSync(receipt, { force: true });
      writeFileSync(receipt, JSON.stringify({ book: record, files }), { mode: 0o600, flag: 'wx' });
      const destination = join(ensure(this.root), book.btih);
      // Whatever was there stays until the new folder is complete.
      if (existsSync(destination)) renameSync(destination, join(stage, 'previous'));
      renameSync(folder, destination);
      this.saved.set(book.id, { book: record, files, folder: destination });
      return { bytes, archive, readers };
    } finally {
      rmSync(stage, { recursive: true, force: true });
    }
  }

  // Share a clone, so nothing BitTorrent does can change the saved copy.
  async share(id, report, signal) {
    const saved = this.saved.get(id);
    if (!saved) throw Error('Unknown book');
    for (const kind of Object.keys(saved.files)) await this.open(id, kind);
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
          kinds: Object.keys(saved.files),
        },
        { limit: 86400000, report, signal },
      );
      return { uploaded };
    } finally {
      rmSync(stage, { recursive: true, force: true });
    }
  }
}
