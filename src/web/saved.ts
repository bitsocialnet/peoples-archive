// Books saved in this browser, and the reader's lists. What the app shows is kept
// apart from the books themselves, so opening it does not load every text.
import { validBook } from '../../catalogue/format.ts';
import type { Book, Format } from '../../catalogue/format.ts';
import type { SavedFile, SavedFiles } from '../bridge.ts';
import type { Contents } from './transfer.ts';

// `lists` are the lists that had the book when it was saved.
export type Entry = { book: Book; files: SavedFiles; lists?: string[] };
type Name = 'books' | 'contents' | 'settings';
const names: Name[] = ['books', 'contents', 'settings'];

const finished = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.addEventListener('success', () => resolve(request.result));
    request.addEventListener('error', () => reject(Error('disk')));
  });
let opened: Promise<IDBDatabase> | undefined;
function database(): Promise<IDBDatabase> {
  opened ??= (async () => {
    const request = indexedDB.open('library', 3);
    request.addEventListener('upgradeneeded', ({ oldVersion }) => {
      // Before the first release, a book was one text.
      for (const name of oldVersion === 2 ? (['books', 'contents'] as const) : []) request.result.deleteObjectStore(name);
      for (const name of names) if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name);
    });
    return finished(request);
  })();
  return opened;
}
async function change(steps: (store: (name: Name) => IDBObjectStore) => void): Promise<void> {
  const transaction = (await database()).transaction(names, 'readwrite');
  const done = new Promise<void>((resolve, reject) => {
    transaction.addEventListener('complete', () => resolve());
    for (const event of ['abort', 'error']) transaction.addEventListener(event, () => reject(Error('disk')));
  });
  steps((name) => transaction.objectStore(name));
  await done;
}

// A private window may refuse to store anything. Then this gives nothing.
export async function entries(): Promise<Entry[] | undefined> {
  try {
    const all = await finished((await database()).transaction('books').objectStore('books').getAll() as IDBRequest<Entry[]>);
    return all.filter(({ book, files }) => validBook(book) && Object.keys(files).length > 0);
  } catch {
    return undefined;
  }
}
// Each file has its own place, so reading a text does not load a large scan.
const placeOf = (id: string, format: Format) => `${id}/${format}`;
export const contents = async (id: string, format: Format): Promise<Contents | undefined> =>
  finished((await database()).transaction('contents').objectStore('contents').get(placeOf(id, format)) as IDBRequest<Contents | undefined>);
// Another tab may have saved or removed files of this book by now. So the new one joins what is saved,
// not what this tab knew, and all of it is given back.
export async function keep(entry: Omit<Entry, 'files'>, format: Format, file: SavedFile, data: Contents): Promise<Entry> {
  const { id } = entry.book;
  let next: Entry = { ...entry, files: { [format]: file } };
  await change((store) => {
    const books = store('books');
    const reading = books.get(id) as IDBRequest<Entry | undefined>;
    reading.addEventListener('success', () => {
      next = { ...next, files: { ...reading.result?.files, ...next.files } };
      books.put(next, id);
      store('contents').put(data, placeOf(id, format));
    });
  });
  return next;
}
export const forget = (id: string): Promise<void> =>
  change((store) => {
    store('books').delete(id);
    // Everything that starts with the ID and a slash. A zero comes right after it.
    store('contents').delete(IDBKeyRange.bound(id + '/', id + '0', false, true));
  });

export async function setting(name: string): Promise<string | undefined> {
  try {
    const value = await finished((await database()).transaction('settings').objectStore('settings').get(name) as IDBRequest<unknown>);
    return typeof value === 'string' ? value : undefined;
  } catch {
    return undefined;
  }
}
export const keepSetting = (name: string, value: string): Promise<void> => change((store) => void store('settings').put(value, name));
// Reads and writes in one step, so no other tab can save in between. Gives what is saved now.
export async function changeSetting(name: string, next: (now: string | undefined) => string): Promise<string> {
  let value = '';
  await change((store) => {
    const settings = store('settings');
    const reading = settings.get(name) as IDBRequest<unknown>;
    reading.addEventListener('success', () => {
      const now = typeof reading.result === 'string' ? reading.result : undefined;
      value = next(now);
      if (value !== now) settings.put(value, name);
    });
  });
  return value;
}

// Parts of lists from communities. They are named by their digest, so an old one is never wrong.
const partName = (sha256: string) => new URL(`lists/${sha256}`, document.baseURI).href;
export const parts = {
  get: async (sha256: string): Promise<Uint8Array<ArrayBuffer> | undefined> => {
    const kept = await caches.match(partName(sha256), { cacheName: 'lists' }).catch(() => undefined);
    return kept && new Uint8Array(await kept.arrayBuffer());
  },
  put: async (sha256: string, data: Uint8Array<ArrayBuffer>): Promise<void> => (await caches.open('lists')).put(partName(sha256), new Response(data)),
  drop: async (sha256: string): Promise<void> => void (await (await caches.open('lists')).delete(partName(sha256))),
};
