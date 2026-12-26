const { contextBridge, ipcRenderer } = require('electron');
const call = (...args) => ipcRenderer.invoke('archive:action', ...args);
contextBridge.exposeInMainWorld('archive', {
  view: () => call('view'),
  trial: () => call('trial'),
  connect: (directory, rpc) => call('connect', { directory, rpc }),
  refresh: () => call('refresh'),
  download: (id, key) => call('download', id, key),
  read: (id) => call('read', id),
  reveal: (id) => call('reveal', id),
  seed: (id) => call('seed', id),
  stop: () => call('stop'),
  onChange: (fn) => ipcRenderer.on('archive:change', (_, view) => fn(view)),
  onSearch: (fn) => ipcRenderer.on('archive:search', () => fn()),
  onSettings: (fn) => ipcRenderer.on('archive:settings', () => fn()),
});
