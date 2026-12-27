// Opens the app without its website. The browser runs this next to the page, and
// asks it first for every file of the app. It answers from a copy on the device,
// so the app also opens without a connection, or when the site is gone.
//
// It must stay a plain script: no imports. The build fills in the files, so each
// new version of the app has a new list, which tells the browser to fetch it.
declare const __SITE__: { version: string; files: string[] };

type Step = Event & { waitUntil: (work: Promise<unknown>) => void };
type Asked = Event & { request: Request; respondWith: (answer: Promise<Response>) => void };
type Scope = {
  registration: { scope: string };
  skipWaiting: () => Promise<void>;
  clients: { claim: () => Promise<void> };
  addEventListener: ((type: 'install' | 'activate', run: (event: Step) => void) => void) & ((type: 'fetch', run: (event: Asked) => void) => void);
};
const worker = self as unknown as Scope;
const { scope } = worker.registration;
const PREFIX = 'app-';
const { version, files } = __SITE__;
const current = PREFIX + version;
// Hosts serve the first page at the folder itself. Some redirect its own name there, and browsers refuse a kept redirect.
const addressOf = (path: string) => scope + (path === 'index.html' ? '' : path);
const known = new Set(files.map(addressOf));

async function keep() {
  const cache = await caches.open(current);
  await Promise.all(
    files.map(async (path) => {
      const url = addressOf(path);
      // Files in this folder are named after their contents, so the last version's copy is as good.
      const same = path.startsWith('assets/') ? await caches.match(url) : undefined;
      const response = same ?? (await fetch(url, { cache: 'no-cache' }));
      if (!response.ok || response.redirected) throw Error('Missing ' + path);
      await cache.put(url, response);
    }),
  );
  await worker.skipWaiting();
}
// A page that is still open may need files of the version before, so that one stays too.
async function tidy() {
  const others = (await caches.keys()).filter((key) => key.startsWith(PREFIX) && key !== current);
  await Promise.all(others.slice(0, -1).map((key) => caches.delete(key)));
  await worker.clients.claim();
}
async function answer(url: string, request: Request) {
  const cache = await caches.open(current);
  return (await cache.match(url)) ?? (await caches.match(url)) ?? fetch(request);
}

worker.addEventListener('install', (event) => event.waitUntil(keep()));
worker.addEventListener('activate', (event) => event.waitUntil(tidy()));
worker.addEventListener('fetch', (event) => {
  const { request } = event;
  const [url] = request.url.split(/[?#]/);
  const wanted = url === scope + 'index.html' ? scope : url;
  if (request.method === 'GET' && (known.has(wanted) || wanted.startsWith(scope + 'assets/'))) event.respondWith(answer(wanted, request));
});
