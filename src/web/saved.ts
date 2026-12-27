// Books saved in this browser, and the reader's lists. What the app shows is kept
// apart from the books themselves, so opening it does not load every text.
import { validBook } from '../../catalogue/format.ts';
import type { Book } from '../../catalogue/format.ts';
import type { SavedFile } from '../bridge.ts';
import type { Contents } from './transfer.ts';

// `lists` are the lists that had the book when it was saved.
export type Entry = { book: Book; file: SavedFile; lists?: string[] };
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
    const request = indexedDB.open('library', 2);
    request.addEventListener('upgradeneeded', () => {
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

export async function setting(name: string): Promise<string | undefined> {
  try {
    const value = await finished((await database()).transaction('settings').objectStore('settings').get(name) as IDBRequest<unknown>);
    return typeof value === 'string' ? value : undefined;
  } catch {
    return undefined;
  }
}
export const keepSetting = (name: string, value: string): Promise<void> => change((store) => void store('settings').put(value, name));

// Parts of lists from communities. They are named by their digest, so an old one is never wrong.
const partName = (sha256: string) => new URL(`lists/${sha256}`, document.baseURI).href;
export const parts = {
  get: async (sha256: string): Promise<Uint8Array<ArrayBuffer> | undefined> => {
    const kept = await caches.match(partName(sha256), { cacheName: 'lists' }).catch(() => undefined);
    return kept && new Uint8Array(await kept.arrayBuffer());
  },
  put: async (sha256: string, data: Uint8Array<ArrayBuffer>): Promise<void> => (await caches.open('lists')).put(partName(sha256), new Response(data)),
};

// Covers that were shown before, the oldest first.
const MAX_PICTURES = 3000;
const pictureName = (id: string) => new URL('covers/' + encodeURIComponent(id), document.baseURI).href;
export const pictures = {
  get: async (id: string): Promise<Uint8Array<ArrayBuffer> | undefined> => {
    const kept = await caches.match(pictureName(id), { cacheName: 'covers' }).catch(() => undefined);
    return kept && new Uint8Array(await kept.arrayBuffer());
  },
  put: async (id: string, data: Uint8Array<ArrayBuffer>): Promise<void> => {
    const cache = await caches.open('covers');
    await cache.put(pictureName(id), new Response(data));
    if (Math.random() > 0.02) return;
    const all = await cache.keys();
    for (const old of all.slice(0, Math.max(0, all.length - MAX_PICTURES))) await cache.delete(old);
  },
};
