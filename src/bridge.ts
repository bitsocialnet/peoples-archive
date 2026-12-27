// What the interface shows and what it can ask for. The Mac app answers from its
// main process, the web app from a worker in the browser.
import type { Format, ListedFile, Rights } from '../catalogue/format.ts';
import type { Question } from '../catalogue/shelves.ts';
import type { Facet, FacetName } from '../catalogue/store.ts';
import type { Offer } from '../indexers/following.ts';
import type { Sizes } from './lib/formats.ts';
import type { Connections } from './lib/network.ts';

export type SavedFile = { path: string; bytes: number; sha256: string; archive: number; readers: number };
export type SavedFiles = Partial<Record<Format, SavedFile>>;

// One indexer's offer of an edition.
type Source = {
  key: string;
  name: string;
  post: string;
  revision: number;
  cid: string;
  v1: string;
  v2: string;
  routers: number[];
};
type Listed = { id: string; title: string; author: string; year: number; canSeed?: boolean };
// A text found in catalogues that indexers posted to a community.
export type Edition = Listed & { sources: Source[]; pg: number; sha256: string; bytes: number; downloaded?: number; item?: undefined };
// A book from one of the reader's lists. `list` is where its description comes
// from, and `n` its place there. `lists` are all the lists that have it.
export type PublicBook = Listed & {
  item: string;
  volume: string;
  language: string;
  btih: string;
  formats: Format[];
  // Only for torrents that archive.org did not make.
  listed?: ListedFile[];
  n?: number;
  list?: string;
  lists?: string[];
  files?: SavedFiles;
  pg?: undefined;
};
export type BookRow = Edition | PublicBook;

export type IndexStatus = 'checking' | 'verified' | 'cached' | 'unavailable' | 'invalid' | 'conflict';
export type IndexInfo = {
  schema: string;
  name: string;
  revision: number;
  cid: string;
  bytes: number;
  sha256: string;
  count: number;
  key: string;
  status: IndexStatus;
  post: string;
  available: number;
};
export type Message = {
  cid: string;
  thread: string;
  about: number[];
  author: string;
  alias: string;
  title: string;
  text: string;
  timestamp: number;
};
// One of the reader's lists. Without `from`, it is the one that comes with the app.
export type ListStatus = 'ready' | 'loading' | 'checking' | 'off' | 'network' | 'integrity' | 'format' | 'gone' | 'broken';
export type ListInfo = {
  key: string;
  name: string;
  about: string;
  created: string;
  count: number;
  ready: number;
  on: boolean;
  status: ListStatus;
  rights: Rights | null;
  from?: { community: string; title: string; author: string; post: string; timestamp: number; sha256: string; at: string[] };
};
// All the lists that are on, taken together.
export type CatalogueInfo = {
  count: number;
  ready: number;
  complete: boolean;
  failed: boolean;
  // The bytes still to fetch, when the web app waits for the reader to ask for them.
  rest?: number;
};
export type Job = {
  id: string;
  action: 'download' | 'seed';
  phase: 'starting' | 'connecting' | 'receiving' | 'seeding' | 'stopping' | 'complete' | 'cancelled' | 'failed';
  key?: string;
  format?: Format;
  public?: boolean;
  peer?: string;
  candidates?: number;
  bytes?: number;
  done?: number;
  total?: number;
  readers?: number;
  uploaded?: number;
  downloaded?: number;
  archive?: number;
  reason?: string;
};
export type TrialPhase = 'hidden' | 'idle' | 'directory' | 'publish' | 'acquire' | 'index' | 'retire' | 'reader' | 'ready';
export type View = {
  trial: TrialPhase;
  status: 'offline' | 'cached' | 'syncing' | 'online';
  title: string;
  connected: boolean;
  directory: string;
  limited: boolean;
  rejected: number;
  indexes: IndexInfo[];
  rows: Edition[];
  lists: ListInfo[];
  catalogue: CatalogueInfo | null;
  // Whether the list that comes with the app was removed, and can be put back.
  canRestore: boolean;
  talk: Message[];
  saved: BookRow[];
  damaged: number;
  job: Job | null;
  problem: '' | 'connection' | 'cache' | 'trial';
};
// The counts behind each filter. `list` counts every list's own books.
export type Facets = Record<FacetName | 'list', Facet>;
export type FoundBooks = { rows: PublicBook[]; total: number };
export type Looked = Offer | { reason: 'address' | 'name' | 'unknown' | 'timeout' | 'worker' };

// Browse and search work everywhere.
export type Library = {
  view: () => Promise<View>;
  search: (query: Question) => Promise<FoundBooks | false>;
  facets: (query: Omit<Question, 'order' | 'offset'>) => Promise<Facets | false>;
  onChange: (fn: (view: View) => void) => void;
  // A picture of the cover. archive.org is only asked if `archive` allows it.
  cover: (id: string, at: Place | undefined, archive: boolean) => Promise<Uint8Array<ArrayBuffer> | undefined>;
};
// The lists, and whom the app asks for them. Everything here is about reading: nothing is ever published.
export type Indexing = {
  look: (address: string) => Promise<Looked>;
  add: (key: string) => Promise<boolean>;
  drop: (key: string) => Promise<boolean>;
  turn: (key: string, on: boolean) => Promise<boolean>;
  move: (key: string, to: number) => Promise<boolean>;
  check: () => Promise<boolean>;
  connections: () => Promise<Connections>;
  setConnections: (connections: Connections) => Promise<boolean>;
};
// Where a book is described: the list, and its place there.
export type Place = { list: string; n: number };
// Getting, reading and sharing a book.
export type Books = {
  // How large each file is. This asks archive.org, unless the book is saved.
  sizes: (id: string, at: Place | undefined) => Promise<Sizes | false>;
  fetch: (id: string, at: Place | undefined, format: Format) => Promise<boolean>;
  readItem: (item: string) => Promise<string | false>;
  seed: (id: string) => Promise<boolean>;
  stop: () => Promise<boolean>;
};
// A browser keeps books where no other program can reach them, so it needs its own way to copy and delete them.
export type Browser = {
  openItem: (item: string) => Promise<boolean>;
  exportItem: (item: string, format: Format) => Promise<boolean>;
  removeItem: (item: string) => Promise<boolean>;
  loadRest: () => void;
  // Whether the app would open without its website. This waits for the copy to finish.
  isKept: () => Promise<boolean>;
  // The whole website as a zip, for somebody who wants to put it online again.
  saveSite: (report: (done: number, total: number) => void) => Promise<boolean>;
};
export type Guide = 'indexer' | 'mirror';
// These need the Mac app: its files, its other BitTorrent workers and a local Bitsocial node.
export type Desktop = {
  trial: () => Promise<boolean>;
  connect: (directory: string, rpc: string) => Promise<boolean>;
  refresh: () => Promise<boolean>;
  download: (id: string, key: string) => Promise<boolean>;
  // 'app' means that no program on this Mac opens the format.
  openItem: (item: string, format: Format) => Promise<boolean | 'app'>;
  revealItem: (item: string, format: Format) => Promise<boolean>;
  read: (id: string) => Promise<string | false>;
  reveal: (id: string) => Promise<boolean>;
  // The website, for somebody who wants to put it online again. The reader picks the folder.
  saveSite: () => Promise<boolean>;
  openGuide: (guide: Guide) => Promise<boolean>;
  onSearch: (fn: () => void) => void;
  onSettings: (fn: () => void) => void;
};
export type Bridge = Library & Books & Indexing & { desktop?: Desktop; browser?: Browser };
