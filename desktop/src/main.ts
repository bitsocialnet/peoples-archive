import { app, BrowserWindow, dialog, ipcMain, nativeTheme, session, shell, Menu, Tray } from 'electron';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { pictureAt } from '../../catalogue/covers.ts';
import { isFormat } from '../../catalogue/format.ts';
import { optionNames } from '../../src/bridge.ts';
import type { Draft, Said, View } from '../../src/bridge.ts';
import { FileLists } from '../../src/lib/formats.ts';
import { readConnections } from '../../src/lib/network.ts';
import { indexerGuide } from '../../src/lib/project.ts';
import { readKeyFile } from '../../talk/key.ts';
import { Controller } from './controller.ts';
import type { Private } from './kubo.ts';
import { People, readAbout } from './people.ts';
import { Shelf } from './shelf.ts';
import { saveSite } from './site.ts';
import { Trial } from './trial.ts';

const startup = process.env.PA_CONNECTION;
delete process.env.PA_CONNECTION;
// Another folder made by catalogue/build.ts, or an empty value for none.
const otherCatalogue = process.env.PA_CATALOGUE;
delete process.env.PA_CATALOGUE;
// The tests give profiles a network of their own.
const only = process.env.PA_PRIVATE;
delete process.env.PA_PRIVATE;
app.setName('People’s Archive');
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch('disable-sync');
app.commandLine.appendSwitch('disable-breakpad');

let window: BrowserWindow | undefined;
let controller: Controller | undefined;
let closing = false;
let tray: Tray | undefined;
const here = join(app.getAppPath(), 'ui/index.html');
const origin = pathToFileURL(here).href;
function send(channel: string, state?: View) {
  if (window && !window.isDestroyed()) window.webContents.send(channel, state);
}

// Everything the interface asks about profiles.
async function askPeople(people: People, action: unknown, given: unknown): Promise<unknown> {
  const [first, second] = Array.isArray(given) ? (given as unknown[]) : [];
  switch (action) {
    case 'create': {
      const { server, saved } = (second ?? {}) as { server?: unknown; saved?: unknown };
      if (saved !== true) return people.create(readAbout(first), server === true);
      if (!window) return false;
      const { canceled, filePaths } = await dialog.showOpenDialog(window, {
        message: 'Choose the file with your key.',
        properties: ['openFile'],
        filters: [{ name: 'Key', extensions: ['txt'] }],
      });
      const key = canceled ? undefined : readKeyFile((await readFile(filePaths[0], 'utf8')).slice(0, 10_000));
      const about = readAbout(first);
      return !!key && people.create({ ...about, name: about.name || key.name }, server === true, key.privateKey);
    }
    case 'edit':
      return people.edit(readAbout(first));
    case 'post':
      return people.post(first);
    case 'erase':
      return people.erase(String(first));
    case 'remove':
      return people.remove();
    case 'follow':
      return people.follow(String(first));
    case 'unfollow':
      return people.unfollow(String(first));
    case 'save-key': {
      const file = people.keyFile();
      if (!file || !window) return false;
      const { canceled, filePath } = await dialog.showSaveDialog(window, { defaultPath: file.name, message: 'Keep this file where you keep your passwords.' });
      if (canceled || !filePath) return false;
      await writeFile(filePath, file.text, { mode: 0o600 });
      return true;
    }
    case 'option': {
      const name = optionNames.find((n) => n === first);
      if (!name || !(await people.option(name, second === true))) return false;
      app.setLoginItemSettings({ openAtLogin: people.options.login });
      return true;
    }
    case 'usage':
      return people.usage();
    default:
      return false;
  }
}

const draftIn = (given: unknown): Draft => {
  const { community, about, title, text, parent } = (given ?? {}) as Record<string, unknown>;
  const said = (v: unknown, most: number) => (typeof v === 'string' ? v.slice(0, most) : '');
  return {
    community: said(community, 100),
    about: said(about, 100),
    title: said(title, 300),
    text: said(text, 8000),
    ...(parent !== undefined && { parent: said(parent, 100) }),
  };
};

function openWindow(): void {
  if (window && !window.isDestroyed()) {
    window.restore();
    window.focus();
    return;
  }
  void app.dock?.show();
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
  void opened.loadFile(here);
}
// While the app may run without a window, this is how the reader sees that it does, and what it shares.
function showTray({ people, job, saved }: View): void {
  if (!people?.options.background) {
    tray?.destroy();
    tray = undefined;
    return;
  }
  if (!tray) {
    tray = new Tray(join(app.getAppPath(), 'trayTemplate.png'));
    tray.setToolTip('People’s Archive');
  }
  const book = job?.action === 'seed' && job.phase === 'seeding' ? saved.find((b) => b.id === job.id)?.title : undefined;
  const profiles = people.node === 'on' ? people.following.length + (people.own ? 1 : 0) : 0;
  const shared = [book && 'Sharing ' + (book.length > 50 ? book.slice(0, 48) + '…' : book), profiles && `Sharing ${profiles} profile${profiles === 1 ? '' : 's'}`].filter(
    (v) => !!v,
  );
  tray.setContextMenu(
    Menu.buildFromTemplate([
      ...(shared.length ? shared : ['Not sharing anything']).map((label) => ({ label: String(label), enabled: false })),
      { type: 'separator' },
      { label: 'Open People’s Archive', click: openWindow },
      { label: 'Quit', click: () => app.quit() },
    ]),
  );
}

async function start() {
  const profile = app.getPath('userData');
  const archive = new Controller(join(profile, 'library'), join(process.resourcesPath, 'native'), (view) => {
    send('archive:change', view);
    showTray(view);
  });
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
    () => archive.people?.writer(),
    () => archive.update(),
  ));
  // The interface can only open a page that a community has just asked for.
  let pages: string[] = [];
  const told = async (said: Promise<Said>): Promise<Said> => {
    const step = await said;
    pages = 'asked' in step ? step.asked.filter(({ type, text }) => type.startsWith('url/') && text.startsWith('https://')).map(({ text }) => text) : [];
    return step;
  };
  // File sizes have a session of their own, because the interface's may only show pictures.
  const outside = session.fromPartition('sizes');
  archive.fileLists = new FileLists((url, init) => outside.fetch(url, init));
  const people = (archive.people = new People({
    program: join(process.resourcesPath, 'native/ipfs'),
    thread: code('host.mjs'),
    home: join(profile, 'people'),
    connections: () => lists.connected,
    changed: () => archive.update(),
    ...(only && { only: JSON.parse(only) as Private }),
  }));
  await archive.load();
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  session.defaultSession.on('will-download', (event) => event.preventDefault());
  // The interface may not reach the network, except to show the archive's covers.
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, ({ url, resourceType }, callback) =>
    callback({ cancel: resourceType !== 'image' || url !== pictureAt(url.split('/')[4] ?? '') }),
  );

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
      case 'cover':
        return typeof arg === 'string' && Number.isSafeInteger(key) ? lists.cover(arg, Number(key)).catch(() => undefined) : undefined;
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
        if (!(await lists.setConnections(readConnections(arg)))) return false;
        void people.restart();
        return true;
      case 'join':
        return lists.talk.join(String(arg));
      case 'leave':
        return lists.talk.leave(String(arg));
      case 'listen':
        return lists.listen();
      case 'say':
        return told(lists.talk.say(draftIn(arg)));
      case 'take-back':
        return told(lists.talk.takeBack(String(arg)));
      case 'answer':
        return told(lists.talk.answer(Array.isArray(arg) ? arg.slice(0, 20).map((v) => String(v).slice(0, 4000)) : []));
      case 'give-up':
        return lists.talk.giveUp();
      case 'open-page':
        if (typeof arg !== 'string' || !pages.includes(arg)) return false;
        await shell.openExternal(arg);
        return true;
      case 'person':
        return people.look(String(arg));
      case 'people':
        return askPeople(people, arg, key).catch(() => false);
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
  if (startup) {
    try {
      if (!archive.connect(JSON.parse(startup))) archive.problem = 'connection';
    } catch {
      archive.problem = 'connection';
    }
  }
  showTray(archive.view());
  // Opened by macOS at login, it stays out of the way.
  if (people.options.background && app.getLoginItemSettings().wasOpenedAtLogin) app.dock?.hide();
  else openWindow();
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  const reopen = () => {
    if (controller && !closing) openWindow();
  };
  app.on('second-instance', reopen);
  app.on('activate', reopen);
  app.on('window-all-closed', () => {
    if (controller?.people?.options.background && !closing) app.dock?.hide();
    else app.quit();
  });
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
