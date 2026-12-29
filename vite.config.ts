import { createHash } from 'node:crypto';
import { cpSync, createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import type { Plugin } from 'vite';

// The Mac app reads its catalogue and everything else through its own bridge,
// so its interface may not connect to anything. It only shows the archive's covers.
// The web app talks to whoever has a book or a list: archive.org, the servers that
// an indexer or the reader named, and other people's computers.
// A bug report also opens SpamBlocker and Cloudflare's check.
const policy = (desktop: boolean) =>
  [
    "default-src 'none'",
    "script-src 'self'" + (desktop ? '' : " 'wasm-unsafe-eval' https://challenges.cloudflare.com"),
    // React sets a few sizes and the theme's colours through the DOM, which this allows.
    "style-src 'self'",
    // Covers of the books that the Internet Archive scanned, and the pictures that people name in their
    // profiles, which can be on any site. The Mac app lets only those through, in desktop/src/main.ts.
    "img-src 'self' data: blob: https:",
    // What a reader saved, played on its page.
    desktop ? "media-src 'none'" : 'media-src blob:',
    "font-src 'self'",
    desktop ? "connect-src 'none'" : "connect-src 'self' https: wss: ws://127.0.0.1:* ws://localhost:*",
    desktop ? "worker-src 'none'" : "worker-src 'self'",
    ...(desktop ? [] : ["manifest-src 'self'", 'frame-src https://spamblocker.bitsocial.net https://challenges.cloudflare.com']),
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');

const page = (desktop: boolean): Plugin => ({
  name: 'page',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler: (html) => ({
      // Vite drops this attribute. It keeps the first frame until the theme is known.
      html: html.replace('<script type="module"', '<script type="module" blocking="render"'),
      tags: [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy(desktop) }, injectTo: 'head-prepend' }],
    }),
  },
});

// catalogue/build.ts makes the catalogue. It is too large for Git, so a fresh
// clone starts without one. Its parts are gzip files. Many servers unpack a .gz
// on the way to the browser, which breaks the digest check, so the web app asks
// for the same files under a neutral name.
const published = (name: string) => name.replace(/\.json\.gz$/, '.part');
const catalogue = (): Plugin => {
  const folder = resolve(import.meta.dirname, 'local/catalogue/build');
  // Lists that the app offers to the reader. catalogue/gutenberg.ts and catalogue/highlights.ts make them.
  const extras = ['gutenberg', 'highlights'];
  const extra = (name: string) => resolve(import.meta.dirname, 'local/catalogue', name);
  let output = '';
  return {
    name: 'catalogue',
    configResolved: ({ root, build }) => {
      output = resolve(root, build.outDir);
    },
    configureServer: ({ middlewares }) => {
      // The catalogue's source code is in a folder of the same name, so leave other requests alone.
      middlewares.use('/catalogue', (request, response, next) => {
        const [, inside, name] = /^\/(?:(gutenberg|highlights)\/)?(manifest\.json|[a-f0-9]{64}\.(?:part|covers))$/.exec(request.url ?? '') ?? [];
        if (!name) {
          next();
          return;
        }
        const file = join(inside ? extra(inside) : folder, name.replace(/\.part$/, '.json.gz'));
        if (!existsSync(file)) {
          response.writeHead(404).end();
          return;
        }
        response.writeHead(200, { 'content-type': name.endsWith('.json') ? 'application/json' : 'application/octet-stream', 'content-length': statSync(file).size });
        createReadStream(file).pipe(response);
      });
    },
    closeBundle: () => {
      const copy = (from: string, to: string) => {
        mkdirSync(to, { recursive: true });
        for (const name of readdirSync(from)) cpSync(join(from, name), join(to, published(name)));
      };
      if (existsSync(join(folder, 'manifest.json'))) copy(folder, join(output, 'catalogue'));
      else console.warn('No catalogue in local/catalogue/build. The site will have no books.');
      for (const name of extras) if (existsSync(join(extra(name), 'manifest.json'))) copy(extra(name), join(output, 'catalogue', name));
    },
  };
};

// src/web/service.ts keeps the app on the reader's device, so it needs to know
// every file. files.json tells the same to whoever saves a copy of the site.
const offline = (): Plugin => {
  let shared = '';
  return {
    name: 'offline',
    apply: 'build',
    configResolved: ({ publicDir }) => {
      shared = publicDir;
    },
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        this.emitFile({ type: 'asset', fileName: 'how-to-host.txt', source: readFileSync(resolve(import.meta.dirname, 'MIRROR.md')) });
        const made = Object.values(bundle);
        const names = [...made.map((file) => file.fileName), 'how-to-host.txt', ...readdirSync(shared)];
        const files = [...new Set([...names, 'files.json'])].sort();
        const hash = createHash('sha256').update(files.join());
        for (const file of made) hash.update(file.type === 'chunk' ? file.code : file.source);
        for (const name of readdirSync(shared)) hash.update(readFileSync(join(shared, name)));
        const site = JSON.stringify({ version: hash.digest('hex').slice(0, 16), files });
        const service = bundle['service.js'];
        if (service?.type !== 'chunk' || !service.code.includes('__SITE__')) throw Error('The service worker is missing');
        service.code = service.code.replaceAll('__SITE__', site);
        this.emitFile({ type: 'asset', fileName: 'files.json', source: site });
      },
    },
  };
};

export default defineConfig(({ mode, command }) => {
  const desktop = mode === 'desktop';
  // The Mac app also carries the website, for readers who want to put it online. It has the catalogue already.
  const bare = mode === 'bare';
  return {
    // Relative paths, so the build works from a folder, an IPFS gateway or the Mac app.
    base: './',
    plugins: [react(), page(desktop), !desktop && offline(), !desktop && !bare && catalogue()],
    // pkc-js uses a few of Node's modules in the browser.
    resolve: desktop ? {} : { alias: { assert: 'assert/', buffer: 'buffer/', events: 'events/' } },
    define: desktop ? {} : { global: 'globalThis', 'process.version': '""', __dirname: '""' },
    server: { port: 5193 },
    worker: { format: 'es' as const },
    optimizeDeps: {
      include: ['react', 'react-dom/client', 'agentation', 'element-source'],
      // It finds its WebAssembly file next to itself.
      exclude: ['@sqlite.org/sqlite-wasm'],
    },
    build: {
      outDir: 'build',
      emptyOutDir: true,
      target: 'es2022',
      assetsInlineLimit: 0,
      ...(!desktop && {
        rolldownOptions: {
          input: { index: resolve(import.meta.dirname, 'index.html'), service: resolve(import.meta.dirname, 'src/web/service.ts') },
          // The browser looks for new versions at an address that stays the same.
          output: { entryFileNames: ({ name }: { name: string }) => (name === 'service' ? 'service.js' : 'assets/[name]-[hash].js') },
        },
      }),
      license: command === 'build' && !desktop ? { fileName: 'third-party-licenses.md' } : false,
    },
  };
});
