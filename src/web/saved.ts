// Books saved in this browser. What the lists show is kept apart from the
// books themselves, so opening the app does not load every text.
import { validBook } from '../../catalogue/format.ts';
import type { Book } from '../../catalogue/format.ts';
import type { SavedFile } from '../bridge.ts';
import type { Contents } from './transfer.ts';

export type Entry = { book: Book; file: SavedFile };
type Name = 'books' | 'contents';

const finished = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.addEventListener('success', () => resolve(request.result));
    request.addEventListener('error', () => reject(Error('disk')));
  });
let opened: Promise<IDBDatabase> | undefined;
function database(): Promise<IDBDatabase> {
  opened ??= (async () => {
    const request = indexedDB.open('library', 1);
    request.addEventListener('upgradeneeded', () => {
      request.result.createObjectStore('books');
      request.result.createObjectStore('contents');
    });
    return finished(request);
  })();
  return opened;
}
async function change(steps: (store: (name: Name) => IDBObjectStore) => void): Promise<void> {
  const transaction = (await database()).transaction(['books', 'contents'], 'readwrite');
  const done = new Promise<void>((resolve, reject) => {
    transaction.addEventListener('complete', () => resolve());
    for (const event of ['abort', 'error']) transaction.addEventListener(event, () => reject(Error('disk')));
  });
  steps((name) => transaction.objectStore(name));
  await done;
}

// A private window may refuse to store anything. Then there are no saved books.
export async function entries(): Promise<Entry[]> {
  try {
    const all = await finished((await database()).transaction('books').objectStore('books').getAll() as IDBRequest<Entry[]>);
    return all.filter(({ book, file }) => validBook(book) && typeof file.sha256 === 'string');
  } catch {
    return [];
  }
}
export const contents = async (id: string): Promise<Contents | undefined> =>
  finished((await database()).transaction('contents').objectStore('contents').get(id) as IDBRequest<Contents | undefined>);
export const keep = (entry: Entry, data: Contents): Promise<void> =>
  change((store) => {
    store('books').put(entry, entry.book.id);
    store('contents').put(data, entry.book.id);
  });
export const forget = (id: string): Promise<void> =>
  change((store) => {
    store('books').delete(id);
    store('contents').delete(id);
  });
