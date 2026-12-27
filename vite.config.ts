import { cpSync, createReadStream, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import type { Plugin } from 'vite';

// The Mac app reads its catalogue and everything else through its own bridge,
// so its interface may not connect to anything at all.
// The web app talks to whoever has a book or a list: archive.org, the servers that
// an indexer or the reader named, and other people's computers.
const policy = (desktop: boolean) =>
  [
    "default-src 'none'",
    "script-src 'self'" + (desktop ? '' : " 'wasm-unsafe-eval'"),
    // React sets a few sizes and the theme's colours through the DOM, which this allows.
    "style-src 'self'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    desktop ? "connect-src 'none'" : "connect-src 'self' https: wss: ws://127.0.0.1:* ws://localhost:*",
    desktop ? "worker-src 'none'" : "worker-src 'self'",
    ...(desktop ? [] : ["manifest-src 'self'"]),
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
  let output = '';
  return {
    name: 'catalogue',
    configResolved: ({ root, build }) => {
      output = resolve(root, build.outDir);
    },
    configureServer: ({ middlewares }) => {
      // The catalogue's source code is in a folder of the same name, so leave other requests alone.
      middlewares.use('/catalogue', (request, response, next) => {
        const name = /^\/(manifest\.json|[a-f0-9]{64}\.(?:part|covers))$/.exec(request.url ?? '')?.[1];
        if (!name) {
          next();
          return;
        }
        const file = join(folder, name.replace(/\.part$/, '.json.gz'));
        if (!existsSync(file)) {
          response.writeHead(404).end();
          return;
        }
        response.writeHead(200, { 'content-type': name.endsWith('.json') ? 'application/json' : 'application/octet-stream', 'content-length': statSync(file).size });
        createReadStream(file).pipe(response);
      });
    },
    closeBundle: () => {
      if (!existsSync(join(folder, 'manifest.json'))) {
        console.warn('No catalogue in local/catalogue/build. The site will have no books.');
        return;
      }
      mkdirSync(join(output, 'catalogue'), { recursive: true });
      for (const name of readdirSync(folder)) cpSync(join(folder, name), join(output, 'catalogue', published(name)));
    },
  };
};

export default defineConfig(({ mode, command }) => {
  const desktop = mode === 'desktop';
  return {
    // Relative paths, so the build works from a folder, an IPFS gateway or the Mac app.
    base: './',
    plugins: [react(), page(desktop), !desktop && catalogue()],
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
      license: command === 'build' && !desktop ? { fileName: 'third-party-licenses.md' } : false,
    },
  };
});
