// What the interface shows and what it can ask for. The Mac app answers from its
// main process, the web app from a worker in the browser.
import type { Rights } from '../catalogue/format.ts';
import type { Facet, FacetName, Filters, Query } from '../catalogue/store.ts';

export type Kind = 'pdf' | 'text';
export type SavedFile = { path: string; bytes: number; sha256: string; archive: number; readers: number };
export type SavedFiles = Partial<Record<Kind, SavedFile>>;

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
// A scanned book from the built-in catalogue. `n` is its place there.
export type PublicBook = Listed & {
  item: string;
  volume: string;
  language: string;
  btih: string;
  n?: number;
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
export type CatalogueInfo = {
  name: string;
  created: string;
  count: number;
  rights: Rights;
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
  kind?: Kind;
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
  catalogue: CatalogueInfo | null;
  talk: Message[];
  saved: BookRow[];
  damaged: number;
  job: Job | null;
  problem: '' | 'connection' | 'cache' | 'trial';
};
export type Facets = Record<FacetName, Facet>;
export type FoundBooks = { rows: PublicBook[]; total: number };

// Browse and search work everywhere.
export type Library = {
  view: () => Promise<View>;
  search: (query: Query) => Promise<FoundBooks | false>;
  facets: (query: Filters) => Promise<Facets | false>;
  onChange: (fn: (view: View) => void) => void;
};
// Getting, reading and sharing a book. The web app does this for the plain text of scanned books.
export type Books = {
  fetch: (id: string, n: number | undefined, kind: Kind) => Promise<boolean>;
  readItem: (item: string) => Promise<string | false>;
  seed: (id: string) => Promise<boolean>;
  stop: () => Promise<boolean>;
};
// A browser keeps books where no other program can reach them, so it needs its own way to copy and delete them.
export type Browser = {
  exportItem: (item: string) => Promise<boolean>;
  removeItem: (item: string) => Promise<boolean>;
  loadRest: () => void;
};
// These need the Mac app: its files, its other BitTorrent workers and a local Bitsocial node.
export type Desktop = {
  trial: () => Promise<boolean>;
  connect: (directory: string, rpc: string) => Promise<boolean>;
  refresh: () => Promise<boolean>;
  download: (id: string, key: string) => Promise<boolean>;
  openItem: (item: string) => Promise<boolean>;
  revealItem: (item: string, kind: Kind) => Promise<boolean>;
  read: (id: string) => Promise<string | false>;
  reveal: (id: string) => Promise<boolean>;
  onSearch: (fn: () => void) => void;
  onSettings: (fn: () => void) => void;
};
export type Bridge = Library & Books & { desktop?: Desktop; browser?: Browser };
