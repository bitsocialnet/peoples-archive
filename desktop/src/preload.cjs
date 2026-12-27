const { contextBridge, ipcRenderer } = require('electron');
const call = (...args) => ipcRenderer.invoke('archive:action', ...args);
contextBridge.exposeInMainWorld('archive', {
  view: () => call('view'),
  trial: () => call('trial'),
  connect: (directory, rpc) => call('connect', { directory, rpc }),
  refresh: () => call('refresh'),
  search: (query) => call('search', query),
  facets: (query) => call('facets', query),
  download: (id, key) => call('download', id, key),
  fetch: (id, n, kind) => call('fetch', id, { n, kind }),
  readItem: (item) => call('read-item', item, 'text'),
  openItem: (item) => call('open-item', item, 'pdf'),
  revealItem: (item, kind) => call('reveal-item', item, kind),
  read: (id) => call('read', id),
  reveal: (id) => call('reveal', id),
  seed: (id) => call('seed', id),
  stop: () => call('stop'),
  onChange: (fn) => ipcRenderer.on('archive:change', (_, view) => fn(view)),
  onSearch: (fn) => ipcRenderer.on('archive:search', () => fn()),
  onSettings: (fn) => ipcRenderer.on('archive:settings', () => fn()),
});
