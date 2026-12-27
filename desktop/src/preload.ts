import { contextBridge, ipcRenderer } from 'electron';
import type { Books, Bridge, Indexing, Library, People, Talking, View } from '../../src/bridge.ts';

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
    people,
    onSearch: (fn) => void ipcRenderer.on('archive:search', () => fn()),
    onSettings: (fn) => void ipcRenderer.on('archive:settings', () => fn()),
  },
};
contextBridge.exposeInMainWorld('archive', bridge);
