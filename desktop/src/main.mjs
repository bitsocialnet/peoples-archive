import { app, BrowserWindow, ipcMain, nativeTheme, session, shell, Menu } from 'electron';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Controller } from './controller.mjs';
import { Shelf } from './shelf.mjs';
import { Trial } from './trial.mjs';

const startup = process.env.PA_CONNECTION;
delete process.env.PA_CONNECTION;
// Another folder made by catalogue/build.mjs, or an empty value for none.
const otherCatalogue = process.env.PA_CATALOGUE;
delete process.env.PA_CATALOGUE;
app.setName('People’s Archive');
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch('disable-sync');
app.commandLine.appendSwitch('disable-breakpad');

let window,
  controller,
  closing = false;
const here = join(app.getAppPath(), 'ui/index.html');
const origin = pathToFileURL(here).href;
function send(state) {
  if (window && !window.isDestroyed()) window.webContents.send('archive:change', state);
}

async function start() {
  const profile = app.getPath('userData');
  controller = new Controller(join(profile, 'library'), join(process.resourcesPath, 'native'), send);
  controller.trial = new Trial(process.resourcesPath, controller);
  const catalogue = otherCatalogue ?? join(process.resourcesPath, 'catalogue');
  if (catalogue && existsSync(join(catalogue, 'manifest.json')))
    controller.shelf = new Shelf(
      catalogue,
      join(profile, 'search'),
      join(app.getAppPath(), 'store.cjs'),
      () => controller.update(),
    );
  await controller.load();
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  session.defaultSession.on('will-download', (event) => event.preventDefault());
  session.defaultSession.webRequest.onBeforeRequest(
    { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
    (_details, callback) => callback({ cancel: true }),
  );

  ipcMain.handle('archive:action', async (_event, action, arg, key) => {
    if (
      !window ||
      window.isDestroyed() ||
      _event.sender !== window.webContents ||
      _event.senderFrame !== window.webContents.mainFrame ||
      _event.senderFrame.url !== origin
    )
      return false;
    switch (action) {
      case 'view':
        return controller.view();
      case 'refresh':
        return controller.refresh();
      case 'connect':
        if (controller.trial.running) return false;
        return controller.connect(arg);
      case 'trial':
        return controller.trial.start();
      case 'download':
      case 'seed':
        return controller.start(action, arg, key);
      case 'search':
      case 'facets':
        return controller[action](arg).catch(() => false);
      case 'fetch':
        return controller.fetch(arg, key).catch(() => false);
      case 'stop':
        return controller.stop();
      case 'read-item':
      case 'open-item':
      case 'reveal-item': {
        try {
          const path = await controller.items.open(arg, key);
          if (action === 'read-item') return key === 'text' && (await readFile(path, 'utf8'));
          if (action === 'open-item') return key === 'pdf' && !(await shell.openPath(path));
          shell.showItemInFolder(path);
          return true;
        } catch {
          return false;
        }
      }
      case 'read':
      case 'reveal': {
        try {
          const { bytes, path } = controller.library.open(arg);
          if (action === 'read') return bytes.toString('utf8');
          shell.showItemInFolder(path);
          return true;
        } catch {
          return false;
        }
      }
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
            click: () => window.webContents.send('archive:settings'),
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
            click: () => window.webContents.send('archive:search'),
          },
          { label: 'Refresh catalogues', accelerator: 'CmdOrCtrl+R', click: () => controller.refresh() },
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
  window = new BrowserWindow({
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
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.webContents.on('will-attach-webview', (event) => event.preventDefault());
  window.once('ready-to-show', () => window.show());
  if (startup) {
    try {
      if (!controller.connect(JSON.parse(startup))) controller.problem = 'connection';
    } catch {
      controller.problem = 'connection';
    }
  }
  await window.loadFile(here);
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
