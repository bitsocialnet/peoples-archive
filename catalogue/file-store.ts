// The store in a file, with the SQLite that comes with Node.
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { gunzipSync } from 'node:zlib';
import { MAX_PART_TEXT, decodePart } from './format.ts';
import { Store } from './store.ts';

export class FileStore extends Store {
  constructor(file: string, manifest: string) {
    const db = new DatabaseSync(file);
    db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA cache_size = -65536;');
    super(db, manifest);
  }

  // Add the next part. `data` is the compressed file, from anywhere.
  add(data: Uint8Array): void {
    const part = this.next;
    if (!part || data.length !== part.bytes || createHash('sha256').update(data).digest('hex') !== part.sha256) throw Error('Part integrity');
    this.insert(decodePart(gunzipSync(data, { maxOutputLength: MAX_PART_TEXT }).toString('utf8'), part.count));
  }
}
