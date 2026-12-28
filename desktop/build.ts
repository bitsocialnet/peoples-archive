// A development build of the Mac app, for this Mac only.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { packager } from '@electron/packager';
import checksums from 'electron/checksums.json' with { type: 'json' };
import electron from 'electron/package.json' with { type: 'json' };
import { build } from 'vite';
import type { Plugin } from 'vite';
import project from '../package.json' with { type: 'json' };
import { draw, drawing, silhouette } from '../scripts/icons.ts';
import { bundleKubo, bundleRuntime } from './runtime.ts';
import type { TrialManifest } from './src/trial.ts';

const root = import.meta.dirname;
const home = resolve(root, '..');
const name = project.productName;
export const app = join(home, 'local/desktop', name + '-darwin-arm64', name + '.app');

// The private trial runs from this checkout. The app only carries a fingerprint
// of the scripts it would start, and no catalogue or book of its own.
const trial = [
  'desktop/lab/host.py',
  'desktop/lab/network.py',
  'desktop/lab/select.ts',
  'desktop/lab/publish.ts',
  'desktop/lab/discuss.ts',
  'desktop/python/torrent.py',
  'desktop/python/peer_discovery.py',
  'desktop/src/bitsocial.ts',
  'desktop/src/catalogue.ts',
  'desktop/src/talk.ts',
  'protocol/publish.ts',
  'protocol/records.ts',
  'cross-app/citation.ts',
  'cross-app/actor.ts',
  'cross-app/lab.py',
  'handoff/community.py',
  'handoff/reader.py',
  'handoff/transport.py',
  'handoff/editions.py',
];
const digest = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');

// The newer format has a dark version of its own. Compiling it takes Xcode 26 or
// newer. Without it, or before macOS 26, the app shows the plain drawing.
function icon(temp: string): string[] {
  const folder = join(temp, 'Archive.iconset');
  mkdirSync(folder);
  const sizes = [];
  for (const size of [16, 32, 128, 256, 512])
    for (const scale of [1, 2]) {
      sizes.push({ size: size * scale, to: join(folder, 'icon_' + size + 'x' + size + (scale === 2 ? '@2x' : '') + '.png') });
    }
  // Apple's grid for icons before macOS 26 leaves a margin around the square.
  draw(drawing({ side: 824, radius: 185, mark: 530 }), sizes);
  execFileSync('/usr/bin/iconutil', ['-c', 'icns', folder]);
  const plain = join(temp, 'Archive.icns');
  try {
    const [, major] =
      /short-bundle-version<\/key>\s*<string>(\d+)/.exec(
        execFileSync('/usr/bin/xcrun', ['actool', '--version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }),
      ) ?? [];
    if (Number(major) >= 26) return [join(root, 'Archive.icon'), plain];
  } catch {}
  console.warn('Xcode 26 or newer was not found, so macOS makes its own dark version of the app icon.');
  return [plain];
}

// Everything the main process needs goes into five files, so nothing is installed next to them.
// pkc-js brings code for opening ports on a home router and for WebRTC. The app
// uses neither, and both would need files of their own at run time.
const unused: Plugin = {
  name: 'unused',
  enforce: 'pre',
  load: (id) => {
    if (id.includes('/@achingbrain/ssdp/dist/src/index.js')) return 'export default () => { throw Error("unused"); };';
    if (!/\/node_modules\/node-datachannel\//.test(id)) return undefined;
    const names = ['IceUdpMuxListener', 'RTCPeerConnection', 'RTCSessionDescription', 'RTCIceCandidate'];
    return `export class PeerConnection {} export { ${names.map((name) => 'PeerConnection as ' + name).join(', ')} };`;
  },
};
async function bundle(entry: string, output: string, dir: string) {
  await build({
    configFile: false,
    root: home,
    // pkc-js has an eval in a part that only runs a community. The bundler warns about it.
    logLevel: ['network-worker.ts', 'host-worker.ts'].includes(entry) ? 'error' : 'warn',
    publicDir: false,
    plugins: [unused],
    ssr: { noExternal: true },
    resolve: { alias: { 'better-sqlite3': join(root, 'src/sqlite.ts') } },
    build: {
      ssr: join(root, 'src', entry),
      target: 'node24',
      outDir: dir,
      emptyOutDir: false,
      minify: true,
      rolldownOptions: { external: ['electron'], output: { format: output.endsWith('.cjs') ? 'cjs' : 'es', entryFileNames: output, codeSplitting: false } },
    },
  });
}

async function make() {
  const temp = mkdtempSync(join(tmpdir(), 'pa-package-'));
  try {
    const dir = join(temp, 'app');
    mkdirSync(dir);
    // The same interface as the web app, without the parts that only a browser needs.
    await build({ root: home, mode: 'desktop', logLevel: 'warn', build: { outDir: join(dir, 'ui') } });
    await bundle('main.ts', 'main.cjs', dir);
    await bundle('store-worker.ts', 'store.cjs', dir);
    await bundle('network-worker.ts', 'network.mjs', dir);
    await bundle('host-worker.ts', 'host.mjs', dir);
    await bundle('preload.ts', 'preload.cjs', dir);
    draw(silhouette, [
      { size: 18, to: join(dir, 'trayTemplate.png') },
      { size: 36, to: join(dir, 'trayTemplate@2x.png') },
    ]);
    const manifest: TrialManifest = {
      root: digest(home),
      bin: relative(home, dirname(process.execPath)),
      scripts: Object.fromEntries(trial.map((path) => [path, digest(readFileSync(join(home, path)))])),
    };
    writeFileSync(join(dir, 'trial.json'), JSON.stringify(manifest));
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: project.name, productName: name, main: 'main.cjs', version: project.version, private: true }));
    // The website, for readers who want to put it online again.
    const site = join(temp, 'site');
    await build({ root: home, mode: 'bare', logLevel: 'warn', build: { outDir: site } });
    const [output] = await packager({
      name,
      dir,
      out: join(home, 'local/desktop'),
      platform: 'darwin',
      arch: 'arm64',
      electronVersion: electron.version,
      download: { checksums },
      icon: icon(temp),
      appBundleId: 'org.peoplesarchive.desktop',
      extendInfo: { LSMinimumSystemVersion: '15.0' },
      asar: false,
      prune: false,
      overwrite: true,
    });
    const resources = join(output, name + '.app', 'Contents/Resources');
    const python = bundleRuntime(join(resources, 'native'));
    const kubo = bundleKubo(join(resources, 'native'));
    // The built-in catalogue, if catalogue/build.ts has made one. It is checked
    // again part by part when the app first reads it.
    const catalogue = join(home, 'local/catalogue/build');
    if (existsSync(join(catalogue, 'manifest.json'))) cpSync(catalogue, join(resources, 'catalogue'), { recursive: true, dereference: true });
    else console.warn('No catalogue in local/catalogue/build. The app will start empty.');
    for (const extra of ['gutenberg', 'highlights']) {
      const folder = join(home, 'local/catalogue', extra);
      if (existsSync(join(folder, 'manifest.json'))) cpSync(folder, join(resources, 'catalogue', extra), { recursive: true, dereference: true });
    }
    cpSync(site, join(resources, 'site'), { recursive: true });
    const notices = join(resources, 'notices');
    cpSync(join(root, 'licenses'), notices, { recursive: true });
    cpSync(join(home, 'LICENSE'), join(notices, 'GPL-3.0.txt'));
    for (const font of ['Newsreader', 'InstrumentSans']) cpSync(join(home, 'src/fonts', font + '-OFL.txt'), join(notices, font + '-OFL.txt'));
    const license = join(resources, 'native/python/lib/python3.11/LICENSE.txt');
    if (existsSync(license)) cpSync(license, join(notices, 'Python.txt'));
    writeFileSync(
      join(notices, 'BUILD.txt'),
      ['Local development build. No updater. Do not redistribute.', 'Electron ' + electron.version, 'Python ' + python, 'libtorrent 2.1.1', 'Kubo ' + kubo].join('\n') +
        '\n',
    );
    execFileSync('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', '--timestamp=none', app], { stdio: ['ignore', 'ignore', 'inherit'] });
    execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' });
    console.log(app);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  await make();
  if (process.argv.includes('--open')) execFileSync('/usr/bin/open', [app]);
}
