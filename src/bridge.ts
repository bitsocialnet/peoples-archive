// What the interface shows and what it can ask for. The Mac app answers from its
// main process, the web app from a worker in the browser.
import type { Book, Format, ListedFile, Rights } from '../catalogue/format.ts';
import type { Question } from '../catalogue/shelves.ts';
import type { Facet, FacetName } from '../catalogue/store.ts';
import type { DirectoriesView } from '../directories/registry.ts';
import type { SignedVoteBundle, VoteEntry } from '../directories/voting.ts';
import type { LiveContestResult, LivePublishResult, PreparedBallot } from '../indexers/voting-node.ts';
import type { Offer } from '../indexers/following.ts';
import type { AddBooksRequest, Added, ContinueRequest, ReportListingRequest } from '../indexers/lists.ts';
import type { Found, Opened } from '../indexers/source.ts';
import type { About, Profile } from '../profiles/profile.ts';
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
  // Only for torrents that archive.org did not make, or open-access direct works.
  listed?: ListedFile[];
  doi?: string;
  // Only when it is something else than a book.
  kind?: Book['kind'];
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
// What somebody wrote in a community. `about` has the IDs of cited archive files
// (empty for general forum discussions). An edition from a private trial is `gutenberg:` and its number.
export type Message = {
  cid: string;
  thread: string;
  // For a reply to a reply.
  parent?: string;
  community: string;
  about: string[];
  author: string;
  alias: string;
  title: string;
  text: string;
  flair?: string;
  link?: string;
  // In the thread of a post that shares a source.
  source?: true;
  timestamp: number;
  // Written here, and what it still waits for.
  mine?: boolean;
  waiting?: 'community' | 'approval';
};
// A community where the reader reads and writes. `listed` is whether one of their sources comes from it.
// `notes` are what to know before writing there. `at` is when it was last read, in seconds.
export type RoomInfo = {
  key: string;
  title: string;
  description?: string;
  flairs?: string[];
  requireFlair?: boolean;
  listed: boolean;
  notes: string[];
  rules: string[];
  at: number;
};
// Where the reader's profile is: with their account, on their own Bitsocial node, or on this Mac.
export type Where = 'account' | 'node' | 'mac';
// The name and key that the reader writes with. Nobody writes with it before it is `kept`: until they have
// an account, or the file with their key.
export type Me = {
  key: string;
  name: string;
  kept: boolean;
  // What is left to do first: say that the file is saved, or type the code from the email.
  step?: 'file' | 'code';
  // Whether they saved the file. Nobody can replace a lost key.
  backedUp: boolean;
  // Logged in with a key whose name isn't known.
  unnamed?: boolean;
  account?: { email: string; host: string; settings?: string };
  profile?: { where: Where; page: Profile };
  // What is going on with that profile. `elsewhere` is when another node has it,
  // and `refused` when the node no longer takes the reader's session or key. `full` is when a node
  // makes no more free profiles for now, and then `full` says which one, and until when.
  hosting?: 'busy' | 'failed' | 'elsewhere' | 'refused' | 'full';
  full?: { where: 'account' | 'node'; retryAt: number };
  // Where the profile was going, if a move `failed` or was `refused`.
  moving?: 'account' | 'node';
};
// Keys that were used here before another one replaced them.
export type Earlier = { key: string; name: string };
// `about` is the optional ID of a cited file. With a `parent`, it is a reply to that message.
export type Draft = { community: string; about?: string; title: string; text: string; flair?: string; link?: string; parent?: string };
// Communities may ask something before they take a message: a question, a picture with letters, or a page to open.
export type Asked = { type: string; text: string };
export type Said = { asked: Asked[] } | { cid: string; waiting: boolean } | { refused: string } | { reason: string };
// One of the reader's lists. Without `from`, it is the one that comes with the app.
export type ListStatus = 'ready' | 'loading' | 'checking' | 'off' | 'network' | 'integrity' | 'format' | 'gone' | 'broken';
export type ListInfo = {
  key: string;
  name: string;
  about: string;
  created: string;
  count: number;
  ready: number;
  // How many of those are of each kind, in the order of `kinds`.
  kinds: number[];
  // Whether it can hold anything else than books.
  mixed: boolean;
  on: boolean;
  status: ListStatus;
  rights: Rights | null;
  directUrl?: string;
  // Made here, from a file or a link. Nobody else has it.
  local?: true;
  // The RSS feed that it keeps up with, and when the app last read that.
  feed?: { url: string; at: number };
  from?: { community: string; title: string; author: string; post: string; timestamp: number; sha256: string; at: string[] };
};
// A list that comes with the app, and that the reader doesn't use.
export type Suggestion = Pick<ListInfo, 'key' | 'name' | 'about' | 'count' | 'mixed'>;
// A source that somebody shared in a community the reader follows, and that the reader hasn't seen before.
export type NewSource = { key: string; name: string; about: string; count: number; author: string; timestamp: number; community: string; title: string };
// A source in a community that the app has read, whether or not the reader follows it. `cid` is the post that shares it,
// which people vote for and reply to. `voting` is whether the community takes votes.
export type SharedSource = NewSource & { cid: string; alias: string; edited?: number; votes: number; voted: boolean; voting: boolean; replies: number };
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
  suggestions: Suggestion[];
  news: NewSource[];
  shared: SharedSource[];
  talk: Message[];
  // All forum topics and replies across followed communities (both general and file-linked).
  topics: Message[];
  // The books in the reader's lists that those messages are about.
  talked: PublicBook[];
  rooms: RoomInfo[];
  me: Me | null;
  earlier: Earlier[];
  // The account service that the reader uses, or would use.
  service: string;
  saved: BookRow[];
  damaged: number;
  job: Job | null;
  problem: '' | 'connection' | 'cache' | 'trial';
  // Profiles that this Mac hosts or keeps. The web app can do neither.
  people: PeopleInfo | null;
  // BSIP-19 directories, pluggable directory sources, and CPASS voting state.
  directories: DirectoriesView;
};
// All off until the reader turns them on.
export type Option = 'background' | 'login' | 'port';
export const optionNames: readonly Option[] = ['background', 'login', 'port'];
export type PeopleInfo = {
  // The node only runs for a reader who has a profile or follows one.
  node: 'off' | 'starting' | 'on' | 'failed';
  // `server` is whether the profile runs on the reader's own server.
  own: (Profile & { server: boolean }) | null;
  following: Profile[];
  options: Record<Option, boolean>;
};
// What the node uses. The traffic is since it started.
export type Usage = { memory: number; disk: number; sent: number; received: number; peers: number; reach: 'public' | 'private' | 'unknown' };
// The counts behind each filter. `list` counts every list's own books.
export type Facets = Partial<Record<FacetName | 'list', Facet>>;
export type FoundBooks = { rows: PublicBook[]; total: number };
export type Looked = Offer | { reason: 'address' | 'name' | 'unknown' | 'timeout' | 'worker' };

// Browse and search work everywhere.
export type Library = {
  view: () => Promise<View>;
  search: (query: Question) => Promise<FoundBooks | false>;
  // Every count, or only the one that is named.
  facets: (query: Omit<Question, 'order' | 'offset'>, only?: FacetName) => Promise<Facets | false>;
  // Books by their ID, from the lists that are on.
  find: (ids: readonly string[]) => Promise<PublicBook[]>;
  onChange: (fn: (view: View) => void) => void;
  // The cover of the book in row `n` of a list, if one came with the list.
  cover: (list: string, n: number) => Promise<Uint8Array<ArrayBuffer> | undefined>;
  // Somebody's profile, from wherever a copy is.
  person: (address: string) => Promise<Seen>;
};
export type Seen = Profile | { reason: 'address' | 'name' | 'unknown' | 'timeout' | 'other' | 'worker' };
// What this Mac does for profiles. Each one says whether it worked.
export type People = {
  follow: (key: string) => Promise<boolean>;
  unfollow: (key: string) => Promise<boolean>;
  option: (name: Option, on: boolean) => Promise<boolean>;
  usage: () => Promise<Usage | false>;
};
// What went wrong with an account, in one of the words of BSIP-26 or of talk/me.ts.
// `retryAt` is when to try again, in seconds, if the service said so.
export type Told = { ok: true } | { problem: string; retryAt?: number };
type SignIn = { email: string; password: string; host: string };
// The reader's name, key, account and profile.
export type Identity = {
  // Without an account. This makes a key and saves the file with it.
  create: (name: string) => Promise<boolean>;
  save: () => Promise<boolean>;
  confirm: () => Promise<boolean>;
  // The text of a file that was saved before.
  restore: (file: string) => Promise<boolean>;
  remove: () => Promise<boolean>;
  // Some account services want to see that a person is asking. Then `sitekey` is for their question.
  service: (host: string) => Promise<{ host: string; sitekey?: string } | { problem: string }>;
  signUp: (request: SignIn & { name: string; check?: string }) => Promise<Told>;
  // The code that the service sent by email.
  verify: (request: { password: string; code: string }) => Promise<Told>;
  // `replaces` is when another key is in use here. Nothing changes before `accept`.
  logIn: (request: SignIn & { code?: string }) => Promise<Told | { replaces: true }>;
  accept: () => Promise<Told>;
  cancel: () => Promise<boolean>;
  // Without `keep`, the key goes too, until the next log-in.
  logOut: (keep: boolean) => Promise<boolean>;
  // Loads the reader's profile again, and makes one for a new account.
  refresh: () => Promise<boolean>;
  // The same, or the move that didn’t go through. `address` is when that was to a node whose address wasn’t kept.
  retry: () => Promise<boolean | 'address'>;
  edit: (about: About) => Promise<boolean>;
  post: (text: string) => Promise<boolean>;
  erase: (cid: string) => Promise<boolean>;
  // Whether a node answers, and takes the key in its address. This changes nothing.
  checkNode: (address: string) => Promise<Told>;
  // Puts the profile somewhere else. Notes stay behind.
  move: (to: Where) => Promise<boolean>;
  unpublish: () => Promise<boolean>;
  saveEarlier: (key: string) => Promise<boolean>;
  dropEarlier: (key: string) => Promise<boolean>;
};
// Reading and writing about books. Only `say`, `takeBack` and `vote` publish anything. When a community asks
// something first, `answer` goes on from there.
export type Talking = {
  join: (community: string) => Promise<boolean>;
  leave: (community: string) => Promise<boolean>;
  listen: () => Promise<boolean>;
  // Read these communities for what people share there, unless the app just did. Gives how many didn't answer.
  discover: (communities: string[], again?: boolean) => Promise<number>;
  say: (draft: Draft) => Promise<Said>;
  takeBack: (cid: string) => Promise<Said>;
  // For a source that somebody shared. Without `on`, it takes the reader's vote back.
  vote: (cid: string, on: boolean) => Promise<Said>;
  answer: (answers: string[]) => Promise<Said>;
  giveUp: () => Promise<boolean>;
};
type PublishOutcome = Said & { ipfsCid?: string; needsHosting?: boolean };
export type MirrorOutcome = { ok: boolean; count?: number; missingParts?: number; reason?: string };

// The lists, and whom the app asks for them.
export type Indexing = {
  look: (address: string) => Promise<Looked>;
  add: (key: string) => Promise<boolean>;
  drop: (key: string) => Promise<boolean>;
  // Stop pointing out these new sources.
  hideNews: (keys: string[]) => Promise<boolean>;
  turn: (key: string, on: boolean) => Promise<boolean>;
  move: (key: string, to: number) => Promise<boolean>;
  check: () => Promise<boolean>;
  connections: () => Promise<Connections>;
  setConnections: (connections: Connections) => Promise<boolean>;
  // Saves a copy of a list as files, with another name if the reader gives it one.
  mirrorList: (key: string, overrides?: { name?: string; about?: string }) => Promise<MirrorOutcome>;
  continueList: (request: ContinueRequest) => Promise<PublishOutcome>;
  reportListing: (request: ReportListingRequest) => Promise<Said>;
  // What a link leads to. Nothing is added yet.
  open: (address: string) => Promise<Opened>;
  addBooks: (request: AddBooksRequest) => Promise<Added>;
  addDirectShard: (url: string, expectedSha256?: string) => Promise<Added>;
};

export type DirectoriesBridge = {
  refresh: (force?: boolean) => Promise<boolean>;
  addSource: (input: { name: string; namespace: string; baseUrl: string }) => Promise<{ ok: true } | { ok: false; reason: string }>;
  toggleSource: (id: string, enabled: boolean) => Promise<boolean>;
  removeSource: (id: string) => Promise<boolean>;
  followSlot: (sourceId: string, code: string, mode: 'top3' | 'winner') => Promise<{ added: number; followed: string[]; reason?: string }>;
  resolveWinner: (sourceId: string, code: string, choice: 'switch' | 'keep-both' | 'keep-current' | 'undo') => Promise<boolean>;
  setAutoSwitch: (sourceId: string, code: string, enabled: boolean) => Promise<boolean>;
  importSnapshot: (sourceId: string, rawJson: string) => Promise<{ ok: true } | { ok: false; reason: string }>;
  setPassConfig: (config: { contract: string; chainId?: number; rpcUrl?: string }) => Promise<boolean>;
  checkPass: (wallet: string) => Promise<{ eligible: boolean; balance: number; supportsErc5192: boolean; error?: string }>;
  recordVote: (sourceId: string, code: string, bundle: SignedVoteBundle) => Promise<boolean>;
  syncContest: (sourceId: string, code: string) => Promise<(LiveContestResult & { ok: true }) | { ok: false; reason: string }>;
  prepareVote: (sourceId: string, code: string, votes: VoteEntry[]) => Promise<(PreparedBallot & { ok: true }) | { ok: false; reason: string }>;
  publishVote: (
    sourceId: string,
    code: string,
    payload: { voter: string; votes: VoteEntry[]; blockNumber: number; signature: string },
  ) => Promise<(LivePublishResult & { ok: true }) | { ok: false; reason: string }>;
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
  // A saved recording, film or picture, for the page to show.
  file: (item: string, format: Format) => Promise<Blob | false>;
  exportItem: (item: string, format: Format) => Promise<boolean>;
  removeItem: (item: string) => Promise<boolean>;
  loadRest: () => void;
  // Whether the app would open without its website. This waits for the copy to finish.
  isKept: () => Promise<boolean>;
  // The whole website as a zip, for somebody who wants to put it online again.
  saveSite: (report: (done: number, total: number) => void) => Promise<boolean>;
};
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
  // How to put the website on another address.
  openGuide: () => Promise<boolean>;
  // A page that a community wants the reader to open before it takes a message.
  openPage: (address: string) => Promise<boolean>;
  // The reader picks a folder of books, or files that list some.
  pickBooks: (kind: 'folder' | 'files') => Promise<Found | false>;
  // Open an open-access HTTPS URL in the reader's browser.
  openUrl: (url: string) => Promise<boolean>;
  people: People;
  onSearch: (fn: () => void) => void;
  onSettings: (fn: () => void) => void;
};
export type Bridge = Library & Books & Indexing & Talking & { me: Identity; directories: DirectoriesBridge; desktop?: Desktop; browser?: Browser };
