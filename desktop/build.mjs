// An offline development build for this Mac. Never writes to sibling projects.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { packager } from '../../modelswarm/desktop/node_modules/@electron/packager/dist/index.js';
import esbuild from '../../bitsocial-discovery/node_modules/esbuild/lib/main.js';
import { modelswarm, bundleRuntime } from './runtime.mjs';

const root = import.meta.dirname;
const out = resolve(root, '../local/desktop');
const name = 'People’s Archive';
const electronVersion = '44.10.1';
const archive = 'electron-v' + electronVersion + '-darwin-arm64.zip';
const checksum = '687f922034f1e991ab34ed7f47c4cb4e5c5e85e974b0ce155c22ce6d6f699aa3';
const cache = join(homedir(), 'Library/Caches/electron');
const electronZipDir =
  process.env.ELECTRON_ZIP_DIR ??
  readdirSync(cache)
    .map((d) => join(cache, d))
    .find((d) => existsSync(join(d, archive)));
if (
  !electronZipDir ||
  createHash('sha256')
    .update(readFileSync(join(electronZipDir, archive)))
    .digest('hex') !== checksum
)
  throw Error('A verified offline Electron archive is required. See desktop/README.md.');
const temp = mkdtempSync(join(tmpdir(), 'pa-package-'));

function icon() {
  const folder = join(temp, 'Archive.iconset');
  mkdirSync(folder);
  for (const size of [16, 32, 128, 256, 512])
    for (const scale of [1, 2]) {
      const target = join(folder, 'icon_' + size + 'x' + size + (scale === 2 ? '@2x' : '') + '.png');
      execFileSync('/usr/bin/sips', [
        '-s',
        'format',
        'png',
        '-Z',
        String(size * scale),
        join(root, 'ui/mark.svg'),
        '--out',
        target,
      ]);
    }
  execFileSync('/usr/bin/iconutil', ['-c', 'icns', folder]);
  return join(temp, 'Archive.icns');
}

try {
  const dir = join(temp, 'app');
  mkdirSync(dir);
  await esbuild.build({
    entryPoints: { main: join(root, 'src/main.mjs'), store: join(root, 'src/store-worker.mjs') },
    bundle: true,
    format: 'cjs',
    target: 'node24',
    platform: 'node',
    external: ['electron'],
    outdir: dir,
    outExtension: { '.js': '.cjs' },
    legalComments: 'eof',
    minify: true,
  });
  cpSync(join(root, 'src/preload.cjs'), join(dir, 'preload.cjs'));
  cpSync(join(root, 'ui'), join(dir, 'ui'), { recursive: true });
  // The explicitly launched trial stays in this checkout. Only a fingerprint
  // and relative binary directory are packaged. No catalogue or book inputs.
  const project = resolve(root, '..');
  const digest = (value) => createHash('sha256').update(value).digest('hex');
  const sources = [
    'desktop/lab/host.py',
    'desktop/lab/network.py',
    'desktop/lab/select.mjs',
    'desktop/lab/publish.mjs',
    'desktop/lab/discuss.mjs',
    'desktop/src/torrent.py',
    'desktop/src/peer_discovery.py',
    'desktop/src/bitsocial.mjs',
    'desktop/src/catalogue.mjs',
    'desktop/src/talk.mjs',
    'cross-app/citation.mjs',
    'cross-app/actor.mjs',
    'cross-app/lab.py',
    'handoff/community.py',
    'handoff/reader.py',
    'handoff/transport.py',
    'handoff/editions.py',
  ];
  writeFileSync(
    join(dir, 'trial.json'),
    JSON.stringify({
      root: digest(project),
      bin: relative(project, dirname(process.execPath)),
      scripts: Object.fromEntries(sources.map((p) => [p, digest(readFileSync(join(project, p)))])),
    }),
  );
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify({
      name: 'peoples-archive',
      productName: name,
      main: 'main.cjs',
      version: '0.1.0',
      private: true,
    }),
  );
  const [output] = await packager({
    name,
    dir,
    out,
    platform: 'darwin',
    arch: 'arm64',
    electronVersion,
    electronZipDir,
    icon: icon(),
    appBundleId: 'org.peoplesarchive.desktop',
    extendInfo: { LSMinimumSystemVersion: '15.0' },
    asar: false,
    asarIntegrityDigest: false,
    prune: false,
    overwrite: true,
  });
  const app = join(output, name + '.app');
  const resources = join(app, 'Contents/Resources');
  const python = bundleRuntime(join(resources, 'native'));
  // The built-in catalogue, if catalogue/build.mjs has made one. It is checked
  // again part by part when the app first reads it.
  const catalogue = resolve(root, '../local/catalogue/build');
  if (existsSync(join(catalogue, 'manifest.json')))
    cpSync(catalogue, join(resources, 'catalogue'), { recursive: true });
  else console.warn('No catalogue in local/catalogue/build. The app will start empty.');
  const notices = join(resources, 'notices');
  cpSync(join(modelswarm, 'LICENSE'), join(notices, 'ModelSwarm-GPL-3.0.txt'));
  for (const file of ['boost.txt', 'libtorrent.txt', 'openssl.txt'])
    cpSync(join(modelswarm, 'desktop/licenses', file), join(notices, file));
  for (const font of ['Newsreader', 'InstrumentSans'])
    cpSync(join(root, 'ui/fonts', font + '-OFL.txt'), join(notices, font + '-OFL.txt'));
  const license = join(resources, 'native/python/lib/python3.11/LICENSE.txt');
  if (existsSync(license)) cpSync(license, join(notices, 'Python.txt'));
  writeFileSync(
    join(notices, 'BUILD.txt'),
    [
      'Local development build. No updater. Do not redistribute.',
      'Electron ' + electronVersion,
      'Python ' + python,
      'libtorrent 2.1.1',
      'ModelSwarm ' +
        execFileSync('git', ['-C', modelswarm, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    ].join('\n') + '\n',
  );
  execFileSync('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', '--timestamp=none', app], {
    stdio: 'inherit',
  });
  execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' });
  console.log(app);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
