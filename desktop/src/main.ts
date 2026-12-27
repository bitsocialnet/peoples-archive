import { app, BrowserWindow, dialog, ipcMain, nativeTheme, session, shell, Menu } from 'electron';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isFormat } from '../../catalogue/format.ts';
import type { View } from '../../src/bridge.ts';
import { FileLists } from '../../src/lib/formats.ts';
import { readConnections } from '../../src/lib/network.ts';
import { indexerGuide } from '../../src/lib/project.ts';
import { Covers } from '../../indexers/covers.ts';
import { Controller } from './controller.ts';
import { pictures } from './pictures.ts';
import { Shelf } from './shelf.ts';
import { saveSite } from './site.ts';
import { Trial } from './trial.ts';

const startup = process.env.PA_CONNECTION;
delete process.env.PA_CONNECTION;
// Another folder made by catalogue/build.ts, or an empty value for none.
const otherCatalogue = process.env.PA_CATALOGUE;
delete process.env.PA_CATALOGUE;
app.setName('People’s Archive');
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch('disable-sync');
app.commandLine.appendSwitch('disable-breakpad');

let window: BrowserWindow | undefined;
let controller: Controller | undefined;
let closing = false;
const here = join(app.getAppPath(), 'ui/index.html');
const origin = pathToFileURL(here).href;
function send(channel: string, state?: View) {
  if (window && !window.isDestroyed()) window.webContents.send(channel, state);
}

async function start() {
  const profile = app.getPath('userData');
  const archive = new Controller(join(profile, 'library'), join(process.resourcesPath, 'native'), (view) => send('archive:change', view));
  controller = archive;
  const trial = new Trial(process.resourcesPath, archive);
  archive.trial = trial;
  const folder = otherCatalogue ?? join(process.resourcesPath, 'catalogue');
  const listed = folder && existsSync(join(folder, 'manifest.json')) ? folder : undefined;
  const website = join(process.resourcesPath, 'site');
  const code = (name: string) => join(app.getAppPath(), name);
  const { lists } = (archive.shelf = new Shelf(
    {
      ...(listed && { catalogue: listed }),
      search: join(profile, 'search'),
      settings: join(profile, 'library'),
      store: code('store.cjs'),
      network: code('network.mjs'),
    },
    () => archive.update(),
  ));
  // The interface may not reach the network, and neither may its session. Covers and file sizes have one of their own.
  const outside = session.fromPartition('covers');
  const covers = new Covers({
    ...pictures(join(profile, 'covers')),
    packed: (list, n) => lists.cover(list, n),
    fetch: (url, init) => outside.fetch(url, init),
  });
  archive.fileLists = new FileLists((url, init) => outside.fetch(url, init));
  await archive.load();
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  session.defaultSession.on('will-download', (event) => event.preventDefault());
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (_details, callback) => callback({ cancel: true }));

  ipcMain.handle('archive:action', async ({ sender, senderFrame }, action: unknown, arg: unknown, key: unknown) => {
    if (!window || window.isDestroyed() || sender !== window.webContents || senderFrame !== window.webContents.mainFrame || senderFrame.url !== origin) return false;
    switch (action) {
      case 'view':
        return archive.view();
      case 'refresh':
        return archive.refresh();
      case 'connect':
        return !trial.running && archive.connect(arg);
      case 'trial':
        return trial.start();
      case 'download':
      case 'seed':
        return archive.start(action, arg, key);
      case 'search':
        return archive.search(arg).catch(() => false);
      case 'facets':
        return archive.facets(arg).catch(() => false);
      case 'cover': {
        const { at, archive: mayAsk } = (key ?? {}) as { at?: { list?: unknown; n?: unknown }; archive?: unknown };
        const place = typeof at?.list === 'string' && Number.isSafeInteger(at.n) ? { list: at.list, n: Number(at.n) } : undefined;
        return typeof arg === 'string' ? covers.get(arg, place, mayAsk === true) : undefined;
      }
      case 'sizes':
        return archive.sizes(arg, key).catch(() => false);
      case 'fetch':
        return archive.fetch(arg, key).catch(() => false);
      case 'stop':
        return archive.stop();
      case 'look':
        return lists.look(String(arg));
      case 'add':
        return lists.add(String(arg));
      case 'drop':
        return lists.drop(String(arg));
      case 'turn':
        return lists.turn(String(arg), key === true);
      case 'move':
        return lists.move(String(arg), Number(key));
      case 'check':
        return lists.check();
      case 'connections':
        return lists.connections();
      case 'set-connections':
        return lists.setConnections(readConnections(arg));
      case 'read-item':
      case 'open-item':
      case 'reveal-item': {
        if (typeof arg !== 'string' || !isFormat(key)) return false;
        try {
          const path = await archive.items.open(arg, key);
          if (action === 'read-item') return key === 'text' && (await readFile(path, 'utf8'));
          if (action === 'open-item') return !(await shell.openPath(path)) || 'app';
          shell.showItemInFolder(path);
          return true;
        } catch {
          return false;
        }
      }
      case 'read':
      case 'reveal': {
        if (typeof arg !== 'string') return false;
        try {
          const { bytes, path } = archive.library.open(arg);
          if (action === 'read') return bytes.toString('utf8');
          shell.showItemInFolder(path);
          return true;
        } catch {
          return false;
        }
      }
      case 'save-site': {
        const { canceled, filePaths } = await dialog.showOpenDialog(window, {
          message: 'Choose where to put the folder with the website.',
          buttonLabel: 'Save here',
          properties: ['openDirectory', 'createDirectory'],
        });
        if (canceled || !filePaths[0]) return false;
        try {
          shell.showItemInFolder(await saveSite(website, listed, filePaths[0]));
          return true;
        } catch {
          return false;
        }
      }
      case 'guide':
        if (arg === 'mirror') return !(await shell.openPath(join(website, 'how-to-host.txt')));
        if (arg !== 'indexer') return false;
        await shell.openExternal(indexerGuide);
        return true;
      default:
        return false;
    }
  });

  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        role: 'appMenu',
        submenu: [
          { role: 'about' },
          { type: 'separator' },
          {
            label: 'Settings…',
            accelerator: 'CmdOrCtrl+,',
            click: () => send('archive:settings'),
          },
          { type: 'separator' },
          { role: 'services' },
          { type: 'separator' },
          { role: 'hide' },
          { role: 'hideOthers' },
          { role: 'unhide' },
          { type: 'separator' },
          { role: 'quit' },
        ],
      },
      { role: 'editMenu' },
      {
        label: 'View',
        submenu: [
          {
            label: 'Search',
            accelerator: 'CmdOrCtrl+F',
            click: () => send('archive:search'),
          },
          { label: 'Refresh catalogues', accelerator: 'CmdOrCtrl+R', click: () => archive.refresh() },
          { type: 'separator' },
          { role: 'resetZoom' },
          { role: 'zoomIn' },
          { role: 'zoomOut' },
          { role: 'togglefullscreen' },
        ],
      },
      { role: 'windowMenu' },
    ]),
  );
  const opened = new BrowserWindow({
    title: 'People’s Archive',
    width: 1240,
    height: 814,
    minWidth: 970,
    minHeight: 650,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#171012' : '#ffffff',
    show: false,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 22 },
    webPreferences: {
      preload: join(app.getAppPath(), 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      webviewTag: false,
      allowRunningInsecureContent: false,
    },
  });
  window = opened;
  opened.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  opened.webContents.on('will-navigate', (event) => event.preventDefault());
  opened.webContents.on('will-attach-webview', (event) => event.preventDefault());
  opened.once('ready-to-show', () => opened.show());
  if (startup) {
    try {
      if (!archive.connect(JSON.parse(startup))) archive.problem = 'connection';
    } catch {
      archive.problem = 'connection';
    }
  }
  await opened.loadFile(here);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (window && !window.isDestroyed()) {
      window.restore();
      window.focus();
    }
  });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', (event) => {
    if (!controller || closing) return;
    event.preventDefault();
    closing = true;
    controller.close().finally(() => app.quit());
  });
  app
    .whenReady()
    .then(start)
    .catch(() => {
      console.error('Unable to start People’s Archive.');
      app.exit(1);
    });
}
