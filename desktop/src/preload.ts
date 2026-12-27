import { contextBridge, ipcRenderer } from 'electron';
import type { Bridge, Library, View } from '../../src/bridge.ts';

const call = (...args: unknown[]) => ipcRenderer.invoke('archive:action', ...args);
const library: Library = {
  view: () => call('view'),
  search: (query) => call('search', query),
  facets: (query) => call('facets', query),
  onChange: (fn) => void ipcRenderer.on('archive:change', (_, view: View) => fn(view)),
};
const bridge: Bridge = {
  ...library,
  desktop: {
    trial: () => call('trial'),
    connect: (directory, rpc) => call('connect', { directory, rpc }),
    refresh: () => call('refresh'),
    download: (id, key) => call('download', id, key),
    fetch: (id, n, kind) => call('fetch', id, { n, kind }),
    readItem: (item) => call('read-item', item, 'text'),
    openItem: (item) => call('open-item', item, 'pdf'),
    revealItem: (item, kind) => call('reveal-item', item, kind),
    read: (id) => call('read', id),
    reveal: (id) => call('reveal', id),
    seed: (id) => call('seed', id),
    stop: () => call('stop'),
    onSearch: (fn) => void ipcRenderer.on('archive:search', () => fn()),
    onSettings: (fn) => void ipcRenderer.on('archive:settings', () => fn()),
  },
};
contextBridge.exposeInMainWorld('archive', bridge);
