// The Python that runs the BitTorrent workers, made small and relocatable.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

const PYTHON = '3.11.15';
const root = resolve(import.meta.dirname, '..');
const workers = join(import.meta.dirname, 'python');
const environment = join(root, 'local/python-' + PYTHON);

// uv downloads this exact Python once, and libtorrent with the hashes pinned here.
function interpreter(): string {
  const python = join(environment, 'bin/python');
  const uv = (...args: string[]) => execFileSync('uv', ['--cache-dir', join(root, 'local/uv-cache'), ...args], { stdio: ['ignore', 'ignore', 'inherit'] });
  if (!existsSync(python)) uv('venv', '--quiet', '--managed-python', '--python', PYTHON, environment);
  const requirements = join(workers, 'requirements.txt');
  uv('pip', 'install', '--quiet', '--require-hashes', '--only-binary=:all:', '--python', python, '--requirements', requirements);
  return python;
}

export function bundleRuntime(native: string): string {
  const [python, modules, version] = execFileSync(
    interpreter(),
    [
      '-IB',
      '-c',
      [
        'import sys, pathlib, libtorrent as lt',
        'assert sys.version_info[:2] == (3, 11) and lt.__version__ == "2.1.1.0"',
        'print(pathlib.Path(sys.base_prefix).resolve())',
        'print(pathlib.Path(lt.__file__).resolve().parents[1])',
        'print(sys.version.split()[0])',
      ].join('\n'),
    ],
    { encoding: 'utf8' },
  )
    .trim()
    .split('\n');
  mkdirSync(native, { recursive: true });
  const binary = join(native, 'python/bin/python3.11');
  cpSync(join(python, 'bin/python3.11'), binary);
  cpSync(join(python, 'lib/python3.11'), join(native, 'python/lib/python3.11'), {
    recursive: true,
    verbatimSymlinks: true,
    filter: (path) => !['__pycache__', 'site-packages', 'ensurepip', 'tkinter', 'idlelib'].includes(basename(path)) && !/^_(tkinter|testclinic)\./.test(basename(path)),
  });
  const config = join(native, 'python/lib/python3.11/_sysconfigdata__darwin_darwin.py');
  writeFileSync(
    config,
    readFileSync(config, 'utf8')
      .replaceAll(python, '@python@')
      .replace(/(?<![\w./])\/install\b/g, '@python@') +
      "\nimport sys\nfor key, value in build_time_vars.items():\n    if isinstance(value, str):\n        build_time_vars[key] = value.replace('@python@', sys.base_prefix)\n",
  );
  for (const name of ['libtorrent', 'libtorrent.dylibs'])
    cpSync(join(modules, name), join(native, name), {
      recursive: true,
      verbatimSymlinks: true,
      filter: (path) => basename(path) !== '__pycache__',
    });
  for (const folder of ['', 'modelswarm'])
    for (const name of readdirSync(join(workers, folder))) if (name.endsWith('.py')) cpSync(join(workers, folder, name), join(native, folder, name));
  const prefix = execFileSync(binary, ['-IBS', '-c', "import sys; sys.path.insert(0,'.'); import torrent, public; print(sys.base_prefix)"], {
    cwd: native,
    encoding: 'utf8',
  }).trim();
  if (realpathSync(prefix) !== realpathSync(join(native, 'python'))) throw Error('Python is not relocatable');
  return version;
}

// The IPFS program that hosts and keeps profiles. It is one file that needs
// nothing but macOS. This copies the one that is installed here: brew install kubo
const KUBO = '0.43.2';
export function bundleKubo(native: string): string {
  let found = '';
  try {
    found = realpathSync(execFileSync('/usr/bin/which', ['ipfs'], { encoding: 'utf8' }).trim());
  } catch {
    throw Error(`Kubo ${KUBO} was not found. Install it with: brew install kubo`);
  }
  const version = execFileSync(found, ['version', '--number'], { encoding: 'utf8' }).trim();
  if (version !== KUBO) throw Error(`This needs Kubo ${KUBO}, and found ${version}.`);
  const libraries = execFileSync('/usr/bin/otool', ['-L', found], { encoding: 'utf8' })
    .split('\n')
    .slice(1)
    .map((line) => line.trim().split(' ')[0])
    .filter(Boolean);
  if (libraries.some((path) => !/^\/(?:usr\/lib|System\/Library)\//.test(path))) throw Error('This Kubo needs files that would be missing on another Mac.');
  cpSync(found, join(native, 'ipfs'));
  return version;
}
