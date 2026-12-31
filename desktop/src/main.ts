import { app, BrowserWindow, dialog, ipcMain, nativeTheme, session, shell, Menu, Tray } from 'electron';
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { pictureAt } from '../../catalogue/covers.ts';
import { isFormat, isOpenUrl, formatsOf } from '../../catalogue/format.ts';
import { checkCuratorPassBalance } from '../../directories/voting.ts';
import type { SignedVoteBundle, VoteEntry } from '../../directories/voting.ts';
import { isFeedState } from '../../indexers/feed.ts';
import { booksIn, shareable } from '../../indexers/files.ts';
import { torrentOf } from '../../indexers/make.ts';
import type { AddBooksRequest, ContinueRequest, ReportListingRequest } from '../../indexers/lists.ts';
import { booksInFile } from '../../indexers/source.ts';
import type { Found } from '../../indexers/source.ts';
import { optionNames } from '../../src/bridge.ts';
import type { Draft, Identity, Said, View } from '../../src/bridge.ts';
import { FileLists, textOf } from '../../src/lib/formats.ts';
import { readConnections, readerTrackers } from '../../src/lib/network.ts';
import { MAX_TORRENT, openTorrent } from '../../src/lib/torrent.ts';
import { readAbout } from '../../profiles/profile.ts';
import { Controller } from './controller.ts';
import { openIdentity } from './identity.ts';
import type { Private } from './kubo.ts';
import { People } from './people.ts';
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

// Everything the interface asks about other people's profiles, and about what runs on this Mac for them.
async function askPeople(people: People, action: unknown, given: unknown): Promise<unknown> {
  const [first, second] = Array.isArray(given) ? (given as unknown[]) : [];
  switch (action) {
    case 'follow':
      return people.follow(String(first));
    case 'unfollow':
      return people.unfollow(String(first));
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
// The same about the reader's own name, key, account and profile. The key never leaves this process.
async function askMe(me: Identity, action: unknown, first: unknown): Promise<unknown> {
  const given = (first ?? {}) as Record<string, unknown>;
  const said = (name: string) => (typeof given[name] === 'string' ? given[name].slice(0, 1000) : '');
  const login = { email: said('email'), password: said('password'), host: said('host') };
  switch (action) {
    case 'save':
    case 'confirm':
    case 'remove':
    case 'accept':
    case 'cancel':
    case 'refresh':
    case 'retry':
    case 'unpublish':
      return me[action]();
    case 'create':
    case 'restore':
    case 'service':
    case 'post':
    case 'erase':
    case 'checkNode':
    case 'saveEarlier':
    case 'dropEarlier':
      return me[action](String(first));
    case 'signUp':
      return me.signUp({ ...login, name: said('name') });
    case 'verify':
      return me.verify({ password: login.password, code: said('code') });
    case 'logIn':
      return me.logIn({ ...login, code: said('code') });
    case 'logOut':
      return me.logOut(first === true);
    case 'edit':
      return me.edit(readAbout(first));
    case 'move':
      return (first === 'account' || first === 'node' || first === 'mac') && me.move(first);
    default:
      return false;
  }
}

const draftIn = (given: unknown): Draft => {
  const { community, about, title, text, flair, link, parent } = (given ?? {}) as Record<string, unknown>;
  const said = (v: unknown, most: number) => (typeof v === 'string' ? v.slice(0, most) : '');
  return {
    community: said(community, 100),
    ...(about !== undefined && { about: said(about, 100) }),
    title: said(title, 300),
    text: said(text, 8000),
    ...(flair !== undefined && { flair: said(flair, 40) }),
    ...(link !== undefined && { link: said(link, 500) }),
    ...(parent !== undefined && { parent: said(parent, 100) }),
  };
};

// Never replaces a file that is already there, unless it holds the same torrent.
function saveBeside(root: string, raw: Buffer): string {
  for (let n = 1; ; n++) {
    const name = basename(root) + (n > 1 ? ' ' + n : '') + '.torrent';
    const path = join(dirname(root), name);
    if (!existsSync(path)) writeFileSync(path, raw, { flag: 'wx' });
    else if (!readFileSync(path).equals(raw)) continue;
    return name;
  }
}

// The reader chooses a folder of their own files, or files that list some.
async function pickBooks(parent: BrowserWindow, folder: boolean): Promise<Found | false> {
  const { canceled, filePaths } = await dialog.showOpenDialog(parent, {
    message: folder ? 'Choose a folder.' : 'Choose a list of files, or a torrent.',
    properties: folder ? ['openDirectory'] : ['openFile', 'multiSelections'],
    ...(!folder && { filters: [{ name: 'Lists and torrents', extensions: ['torrent', 'json', 'ndjson', 'jsonl', 'xml', 'atom', 'csv'] }] }),
  });
  if (canceled || !filePaths[0]) return false;
  if (!folder) {
    const found = await Promise.all(filePaths.map(async (path) => booksInFile(path, new Uint8Array(await readFile(path)))));
    return { books: found.flatMap((f) => f.books), skipped: found.reduce((n, f) => n + f.skipped, 0), name: (found.find((f) => f.books.length) ?? found[0]).name };
  }
  const [root] = filePaths;
  const all = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => relative(root, join(f.parentPath, f.name)).split(sep).join('/'))
    .sort()
    .map((path) => ({ path, bytes: statSync(join(root, path)).size }));
  const files = shareable(all);
  if (!files.length) return { books: [], skipped: 0, name: basename(root) };
  async function* blocks() {
    for (const { path } of files) yield* createReadStream(join(root, path)) as AsyncIterable<Uint8Array>;
  }
  const raw = await torrentOf(basename(root), files, blocks(), readerTrackers);
  if (raw.length > MAX_TORRENT) throw Error('too many files for one torrent');
  // Next to the folder, so the reader can share the files from any BitTorrent app.
  const torrent = saveBeside(root, raw);
  const { books, skipped } = booksIn(await openTorrent(new Uint8Array(raw)));
  return { books, skipped: skipped.length, name: basename(root).slice(0, 60), torrent };
}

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
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0e1420' : '#ffffff',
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
  // It can also hold nothing but the lists that the app suggests.
  const listed = folder && existsSync(folder) ? folder : undefined;
  const website = join(process.resourcesPath, 'site');
  const code = (name: string) => join(app.getAppPath(), name);
  // File sizes and directory snapshots use an isolated session partition, because the interface's may only show pictures.
  const outside = session.fromPartition('sizes');
  const outsideFetch: typeof fetch = (url, init) => outside.fetch(String(url), init);
  archive.fileLists = new FileLists((url, init) => outside.fetch(url, init));
  const { lists, directories } = (archive.shelf = new Shelf(
    {
      ...(listed && { catalogue: listed }),
      search: join(profile, 'search'),
      settings: join(profile, 'library'),
      store: code('store.cjs'),
      network: code('network.mjs'),
    },
    () => archive.me?.writer(),
    () => archive.update(),
    {
      fetch: outsideFetch,
      pinIpfs: (text) => (archive.people ? archive.people.pinIpfs(text) : Promise.reject(Error('ipfs'))),
      askAround: (btih): Promise<Uint8Array<ArrayBuffer>> => archive.items.askAround(btih, lists.connected.trackers),
    },
  ));
  // The interface can only open a page that a community has just asked for.
  let pages: string[] = [];
  const told = async <T extends Said>(said: Promise<T>): Promise<T> => {
    const step = await said;
    pages = 'asked' in step ? step.asked.filter(({ type, text }) => type.startsWith('url/') && text.startsWith('https://')).map(({ text }) => text) : [];
    return step;
  };
  const people = (archive.people = new People({
    program: join(process.resourcesPath, 'native/ipfs'),
    thread: code('host.mjs'),
    home: join(profile, 'people'),
    connections: () => lists.connected,
    key: () => archive.me?.writer()?.privateKey,
    changed: () => archive.update(),
    ...(only && { only: JSON.parse(only) as Private }),
  }));
  const me = (archive.me = openIdentity(join(profile, 'library'), join(profile, 'people'), {
    changed: () => archive.update(),
    saveAs: async (text, name) => {
      if (!window) return false;
      const { canceled, filePath } = await dialog.showSaveDialog(window, { defaultPath: name, message: 'Keep this file where you keep your passwords.' });
      if (canceled || !filePath) return false;
      await writeFile(filePath, text, { mode: 0o600 });
      return true;
    },
    node: () => lists.connected.node,
    away: (...errand) => lists.away(...errand),
    say: (key, text) => lists.talk.note(key, text),
    takeBack: (key, cid) => lists.talk.eraseNote(key, cid),
    home: {
      own: () => {
        const { own } = people.view();
        return own && { where: own.server ? 'node' : 'mac', page: own };
      },
      create: (about, server) => people.create(about, server),
      edit: (about) => people.edit(about),
      post: (text) => people.post(text),
      erase: (cid) => people.erase(cid),
      remove: () => people.remove(),
    },
  }));
  await archive.load();
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  session.defaultSession.on('will-download', (event) => event.preventDefault());
  // The interface may not reach the network, except to show the archive's covers and people's pictures.
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, ({ url, resourceType }, callback) =>
    callback({ cancel: resourceType !== 'image' || (url !== pictureAt(url.split('/')[4] ?? '') && !archive.isPicture(url)) }),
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
        return archive.facets(arg, key).catch(() => false);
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
      case 'hide-news':
        return Array.isArray(arg) && lists.hideNews(arg.map(String));
      case 'turn':
        return lists.turn(String(arg), key === true);
      case 'move':
        return lists.move(String(arg), Number(key));
      case 'check':
        return lists.check();
      case 'mirror-list': {
        if (!window || typeof arg !== 'string') return { ok: false, reason: 'format' };
        try {
          const ov = key && typeof key === 'object' ? (key as { name?: unknown; about?: unknown }) : undefined;
          const overrides =
            ov && (typeof ov.name === 'string' || typeof ov.about === 'string')
              ? {
                  ...(typeof ov.name === 'string' && { name: ov.name.slice(0, 60) }),
                  ...(typeof ov.about === 'string' && { about: ov.about.slice(0, 300) }),
                }
              : undefined;
          const bundle = await lists.mirror(arg, overrides);
          const { canceled, filePaths } = await dialog.showOpenDialog(window, {
            message: `Choose where to save “${bundle.name}”.`,
            buttonLabel: 'Save here',
            properties: ['openDirectory', 'createDirectory'],
          });
          if (canceled || !filePaths[0]) return { ok: false, reason: 'cancelled' };
          const folderName =
            bundle.name
              .replace(/[^\p{L}\p{N} ._-]+/gu, ' ')
              .trim()
              .slice(0, 60) || 'collection';
          const out = join(filePaths[0], folderName);
          mkdirSync(out, { recursive: true });
          for (const file of bundle.files) await writeFile(join(out, file.path), file.data);
          shell.showItemInFolder(join(out, 'manifest.json'));
          return { ok: true, count: bundle.count, missingParts: bundle.missingParts };
        } catch (error) {
          return { ok: false, reason: error instanceof Error ? error.message : 'worker' };
        }
      }
      case 'continue-list': {
        const req = (arg ?? {}) as Partial<ContinueRequest>;
        if (typeof req.key !== 'string' || typeof req.community !== 'string') return { reason: 'format' };
        return told(
          lists.continueList({
            key: req.key.slice(0, 300),
            community: req.community.slice(0, 120),
            name: typeof req.name === 'string' ? req.name.slice(0, 60) : undefined,
            about: typeof req.about === 'string' ? req.about.slice(0, 300) : undefined,
            at: Array.isArray(req.at) ? req.at.filter((x): x is string => typeof x === 'string').slice(0, 8) : undefined,
            pinIpfs: req.pinIpfs !== false,
          }),
        );
      }
      case 'open':
        return lists.open(String(arg ?? ''));
      case 'add-books': {
        const req = (arg ?? {}) as Partial<AddBooksRequest>;
        if (typeof req.name !== 'string' || !Array.isArray(req.books)) return { ok: false, reason: 'empty' };
        return lists.addBooks({
          name: req.name.slice(0, 60),
          about: typeof req.about === 'string' ? req.about.slice(0, 300) : '',
          books: req.books,
          ...(typeof req.into === 'string' && { into: req.into }),
          ...(isFeedState(req.feed) && { feed: req.feed }),
        });
      }
      case 'find':
        return Array.isArray(arg) ? lists.find(arg.filter((id): id is string => typeof id === 'string').slice(0, 50)).catch(() => []) : [];
      case 'report-listing': {
        const req = (arg ?? {}) as Partial<ReportListingRequest>;
        if (typeof req.listKey !== 'string' || typeof req.bookId !== 'string' || typeof req.title !== 'string' || typeof req.reason !== 'string')
          return { reason: 'format' };
        return told(
          lists.reportListing({
            listKey: req.listKey.slice(0, 300),
            bookId: req.bookId.slice(0, 200),
            title: req.title.slice(0, 300),
            reason: req.reason.slice(0, 120),
            details: typeof req.details === 'string' ? req.details.slice(0, 2000) : '',
          }),
        );
      }
      case 'add-direct-shard':
        return lists.addDirectShard(String(arg ?? ''), typeof key === 'string' ? key : undefined);
      case 'pick-books':
        return window ? pickBooks(window, arg === 'folder') : false;
      case 'open-url': {
        if (!isOpenUrl(arg)) return false;
        await shell.openExternal(arg);
        return true;
      }
      case 'directories': {
        const [first, second, third] = Array.isArray(key) ? (key as unknown[]) : [];
        switch (arg) {
          case 'refresh':
            await directories.refresh(first === true);
            return true;
          case 'add-source': {
            const input = (first ?? {}) as { name?: unknown; namespace?: unknown; baseUrl?: unknown };
            const res = directories.addSource({
              name: String(input.name ?? ''),
              namespace: String(input.namespace ?? ''),
              baseUrl: String(input.baseUrl ?? ''),
            });
            if (res.ok) void directories.refresh(true);
            return res.ok ? { ok: true } : res;
          }
          case 'toggle-source':
            return directories.toggleSource(String(first), second === true);
          case 'remove-source':
            return directories.removeSource(String(first));
          case 'follow-slot': {
            const sourceId = String(first);
            const code = String(second);
            const mode = third === 'winner' ? 'winner' : 'top3';
            const slot = directories.view().slots.find((s) => s.sourceId === sourceId && s.code === code);
            if (!slot) return { added: 0, followed: [], reason: 'unknown' };
            const targets =
              slot.topThree.length > 0
                ? (mode === 'winner' ? (slot.winner ? [slot.winner] : []) : slot.topThree).map((c) => c.address)
                : slot.nominations.slice(0, mode === 'winner' ? 1 : 3).map((n) => n.name ?? n.publicKey);
            if (!targets.length) return { added: 0, followed: [], reason: 'empty' };
            let added = 0;
            let reachable = 0;
            const followed: string[] = [];
            for (const address of targets) {
              try {
                const res = await lists.followCommunity(address);
                reachable++;
                added += res.added;
                if (res.followed > 0) followed.push(address);
              } catch {}
            }
            if (followed.length) directories.recordSubscription(sourceId, code, followed);
            return { added, followed, ...(!followed.length && { reason: reachable ? 'none-added' : 'timeout' }) };
          }
          case 'resolve-winner': {
            const choice = third === 'switch' || third === 'keep-both' || third === 'keep-current' || third === 'undo' ? third : undefined;
            return !!choice && (await directories.applyWinnerChoice(String(first), String(second), choice));
          }
          case 'set-auto-switch':
            return directories.setAutoSwitch(String(first), String(second), third === true);
          case 'import-snapshot': {
            const res = directories.importSnapshot(String(first), String(second));
            if (res.ok) await directories.reconcileAutoSwitches();
            return res.ok ? { ok: true } : res;
          }
          case 'set-pass': {
            const cfg = (first ?? {}) as { contract?: unknown; chainId?: unknown; rpcUrl?: unknown };
            return directories.setPassConfig({
              contract: String(cfg.contract ?? ''),
              chainId: typeof cfg.chainId === 'number' ? cfg.chainId : undefined,
              rpcUrl: typeof cfg.rpcUrl === 'string' ? cfg.rpcUrl : undefined,
            });
          }
          case 'check-pass': {
            const pass = directories.view().pass;
            if (!pass.contract) return { eligible: false, balance: 0, supportsErc5192: false, error: 'Curator Pass contract is not deployed yet.' };
            return checkCuratorPassBalance(pass.rpcUrl, pass.contract, String(first ?? ''), outsideFetch);
          }
          case 'record-vote':
            return directories.recordVote(String(first), String(second), third as SignedVoteBundle);
          case 'sync-contest': {
            const sourceId = String(first);
            const code = String(second);
            const criteria = directories.criteriaFor(sourceId, code);
            const pass = directories.view().pass;
            if (!criteria || !pass.contract) return { ok: false, reason: 'Configure a CPASS contract first.' };
            try {
              const res = await lists.voteSync(criteria, pass.rpcUrl);
              directories.applyLiveTally(sourceId, code, res.ranking, res.peers);
              return { ok: true, ...res };
            } catch (error) {
              return { ok: false, reason: error instanceof Error ? error.message : 'Could not sync live votes.' };
            }
          }
          case 'prepare-vote': {
            const sourceId = String(first);
            const code = String(second);
            const criteria = directories.criteriaFor(sourceId, code);
            const pass = directories.view().pass;
            if (!criteria || !pass.contract) return { ok: false, reason: 'Configure a CPASS contract first.' };
            try {
              const res = await lists.votePrepare(criteria, pass.rpcUrl, (third as VoteEntry[]) ?? []);
              return { ok: true, ...res };
            } catch (error) {
              return { ok: false, reason: error instanceof Error ? error.message : 'Could not prepare ballot.' };
            }
          }
          case 'publish-vote': {
            const sourceId = String(first);
            const code = String(second);
            const criteria = directories.criteriaFor(sourceId, code);
            const pass = directories.view().pass;
            if (!criteria || !pass.contract) return { ok: false, reason: 'Configure a CPASS contract first.' };
            try {
              const payload = third as { voter: string; votes: VoteEntry[]; blockNumber: number; signature: string };
              const res = await lists.votePublish(criteria, pass.rpcUrl, payload);
              directories.applyLiveTally(sourceId, code, res.ranking);
              return { ok: true, ...res };
            } catch (error) {
              return { ok: false, reason: error instanceof Error ? error.message : 'Could not broadcast vote.' };
            }
          }
          default:
            return false;
        }
      }
      case 'connections':
        return lists.connections();
      case 'set-connections':
        if (!(await lists.setConnections(readConnections(arg)))) return false;
        void people.restart();
        return true;
      case 'join':
        return lists.talk.join(String(arg));
      case 'leave':
        return lists.leave(String(arg));
      case 'listen':
        return lists.listen();
      case 'discover':
        return Array.isArray(arg)
          ? lists.discover(
              arg.slice(0, 24).map((address) => String(address).slice(0, 300)),
              key === true,
            )
          : 0;
      case 'say':
        return told(lists.talk.say(draftIn(arg)));
      case 'take-back':
        return told(lists.talk.takeBack(String(arg)));
      case 'vote':
        return told(lists.vote(String(arg), key === true));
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
      case 'me':
        return askMe(me.actions, arg, key).catch(() => false);
      case 'read-item':
      case 'open-item':
      case 'reveal-item': {
        if (typeof arg !== 'string' || !isFormat(key)) return false;
        try {
          const path = await archive.items.open(arg, key);
          if (action === 'read-item') return key === 'text' && textOf(new Uint8Array(await readFile(path)));
          // A program from somebody else is only shown. The reader decides what to do with it.
          if (action === 'open-item' && !formatsOf.software.includes(key)) return !(await shell.openPath(path)) || 'app';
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
        return !(await shell.openPath(join(website, 'how-to-host.txt')));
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
