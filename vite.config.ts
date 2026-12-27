import { cpSync, createReadStream, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import type { Plugin } from 'vite';
import { readerTrackers } from './src/lib/network.ts';

// The Mac app reads its catalogue and everything else through its own bridge,
// so its interface may not connect to anything at all.
// The web app may also ask archive.org for a book, trackers for other readers,
// and the Bitsocial gateways and SpamBlocker when someone sends a bug report.
const policy = (desktop: boolean, trackers: string) =>
  [
    "default-src 'none'",
    "script-src 'self'" + (desktop ? '' : " 'wasm-unsafe-eval' https://challenges.cloudflare.com"),
    // React sets a few sizes and the theme's colours through the DOM, which this allows.
    "style-src 'self'",
    desktop ? "img-src 'self' data:" : "img-src 'self' data: blob:",
    "font-src 'self'",
    desktop
      ? "connect-src 'none'"
      : `connect-src 'self' https://img-api.bitsocialforge.com https://archive.org https://*.archive.org https://ipfsgateway.xyz https://gateway.routing.lol https://gateway.routerofbitsocial.xyz https://pubsubprovider.xyz https://pubsub.routing.lol ${trackers}`.trim(),
    desktop ? "worker-src 'none'" : "worker-src 'self'",
    ...(desktop ? [] : ["manifest-src 'self'", 'frame-src https://spamblocker.bitsocial.net https://challenges.cloudflare.com']),
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');

const page = (desktop: boolean, trackers: string): Plugin => ({
  name: 'page',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler: (html) => ({
      // Vite drops this attribute. It keeps the first frame until the theme is known.
      html: html.replace('<script type="module"', '<script type="module" blocking="render"'),
      tags: [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy(desktop, trackers) }, injectTo: 'head-prepend' }],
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
        const name = /^\/(manifest\.json|[a-f0-9]{64}\.part)$/.exec(request.url ?? '')?.[1];
        if (!name) {
          next();
          return;
        }
        const file = join(folder, name.replace(/\.part$/, '.json.gz'));
        if (!existsSync(file)) {
          response.writeHead(404).end();
          return;
        }
        response.writeHead(200, { 'content-type': name.endsWith('.part') ? 'application/octet-stream' : 'application/json', 'content-length': statSync(file).size });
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
  const trackers = loadEnv(mode, import.meta.dirname, 'VITE_').VITE_TRACKERS ?? readerTrackers.join(' ');
  return {
    // Relative paths, so the build works from a folder, an IPFS gateway or the Mac app.
    base: './',
    plugins: [react(), page(desktop, trackers), !desktop && catalogue()],
    // The browser entry of pkc-js depends on these Node-compatible modules.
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
