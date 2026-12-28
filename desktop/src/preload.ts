import { contextBridge, ipcRenderer } from 'electron';
import type { Books, Bridge, DirectoriesBridge, Indexing, Library, People, Talking, View } from '../../src/bridge.ts';

const call = (...args: unknown[]) => ipcRenderer.invoke('archive:action', ...args);
const library: Library = {
  view: () => call('view'),
  search: (query) => call('search', query),
  facets: (query) => call('facets', query),
  cover: (list, n) => call('cover', list, n),
  person: (address) => call('person', address),
  onChange: (fn) => void ipcRenderer.on('archive:change', (_, view: View) => fn(view)),
};
const books: Books = {
  sizes: (id, at) => call('sizes', id, at),
  fetch: (id, at, format) => call('fetch', id, { at, format }),
  readItem: (item) => call('read-item', item, 'text'),
  seed: (id) => call('seed', id),
  stop: () => call('stop'),
};
const indexing: Indexing = {
  look: (address) => call('look', address),
  add: (key) => call('add', key),
  drop: (key) => call('drop', key),
  turn: (key, on) => call('turn', key, on),
  move: (key, to) => call('move', key, to),
  check: () => call('check'),
  connections: () => call('connections'),
  setConnections: (connections) => call('set-connections', connections),
  mirrorList: (key, overrides) => call('mirror-list', key, overrides),
  exportMirrorDraft: (request) => call('export-mirror-draft', request),
  continueList: (request) => call('continue-list', request),
  publishList: (request) => call('publish-list', request),
  reportListing: (request) => call('report-listing', request),
  inspectCollection: (url) => call('inspect-collection', url),
  addDirectShard: (url, sha256) => call('add-direct-shard', url, sha256),
};
const directories: DirectoriesBridge = {
  refresh: (force) => call('directories', 'refresh', [force]),
  addSource: (input) => call('directories', 'add-source', [input]),
  toggleSource: (id, enabled) => call('directories', 'toggle-source', [id, enabled]),
  removeSource: (id) => call('directories', 'remove-source', [id]),
  followSlot: (sourceId, code, mode) => call('directories', 'follow-slot', [sourceId, code, mode]),
  resolveWinner: (sourceId, code, choice) => call('directories', 'resolve-winner', [sourceId, code, choice]),
  setAutoSwitch: (sourceId, code, enabled) => call('directories', 'set-auto-switch', [sourceId, code, enabled]),
  importSnapshot: (sourceId, rawJson) => call('directories', 'import-snapshot', [sourceId, rawJson]),
  setPassConfig: (config) => call('directories', 'set-pass', [config]),
  checkPass: (wallet) => call('directories', 'check-pass', [wallet]),
  recordVote: (sourceId, code, bundle) => call('directories', 'record-vote', [sourceId, code, bundle]),
  syncContest: (sourceId, code) => call('directories', 'sync-contest', [sourceId, code]),
  prepareVote: (sourceId, code, votes) => call('directories', 'prepare-vote', [sourceId, code, votes]),
  publishVote: (sourceId, code, payload) => call('directories', 'publish-vote', [sourceId, code, payload]),
};
const talking: Talking = {
  join: (community) => call('join', community),
  leave: (community) => call('leave', community),
  listen: () => call('listen'),
  say: (draft) => call('say', draft),
  takeBack: (cid) => call('take-back', cid),
  answer: (answers) => call('answer', answers),
  giveUp: () => call('give-up'),
};
const people: People = {
  create: (about, where) => call('people', 'create', [about, where]),
  edit: (about) => call('people', 'edit', [about]),
  post: (text) => call('people', 'post', [text]),
  erase: (cid) => call('people', 'erase', [cid]),
  remove: () => call('people', 'remove', []),
  saveKey: () => call('people', 'save-key', []),
  follow: (key) => call('people', 'follow', [key]),
  unfollow: (key) => call('people', 'unfollow', [key]),
  option: (name, on) => call('people', 'option', [name, on]),
  usage: () => call('people', 'usage', []),
};
const bridge: Bridge = {
  ...library,
  ...books,
  ...indexing,
  ...talking,
  directories,
  desktop: {
    trial: () => call('trial'),
    connect: (directory, rpc) => call('connect', { directory, rpc }),
    refresh: () => call('refresh'),
    download: (id, key) => call('download', id, key),
    openItem: (item, format) => call('open-item', item, format),
    revealItem: (item, format) => call('reveal-item', item, format),
    read: (id) => call('read', id),
    reveal: (id) => call('reveal', id),
    saveSite: () => call('save-site'),
    openGuide: (guide) => call('guide', guide),
    openPage: (address) => call('open-page', address),
    pickPublishSource: (kind) => call('pick-publish-source', kind),
    openUrl: (url) => call('open-url', url),
    people,
    onSearch: (fn) => void ipcRenderer.on('archive:search', () => fn()),
    onSettings: (fn) => void ipcRenderer.on('archive:settings', () => fn()),
  },
};
contextBridge.exposeInMainWorld('archive', bridge);
