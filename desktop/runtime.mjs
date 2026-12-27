// Same minimal native layout as ModelSwarm for Mac. All inputs are local.
import { execFileSync } from 'node:child_process';
import { basename, join, resolve } from 'node:path';
import { cpSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';

export const modelswarm = resolve(import.meta.dirname, '../../modelswarm');
export function bundleRuntime(native) {
  const interpreter = join(modelswarm, 'cli/.venv/bin/python');
  const [python, modules, version] = execFileSync(
    interpreter,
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
    filter: (path) =>
      !['__pycache__', 'site-packages', 'ensurepip', 'tkinter', 'idlelib'].includes(basename(path)) &&
      !/^_(tkinter|testclinic)\./.test(basename(path)),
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
  for (const name of ['__init__', 'engine', 'packing', 'hybrid', 'cache', 'manifest', 'formats'])
    cpSync(join(modelswarm, 'cli/src/modelswarm', name + '.py'), join(native, 'modelswarm', name + '.py'));
  cpSync(join(import.meta.dirname, 'src/torrent.py'), join(native, 'torrent.py'));
  cpSync(join(import.meta.dirname, 'src/peer_discovery.py'), join(native, 'peer_discovery.py'));
  cpSync(join(import.meta.dirname, 'src/public.py'), join(native, 'public.py'));
  const prefix = execFileSync(
    binary,
    ['-IBS', '-c', "import sys; sys.path.insert(0,'.'); import torrent, public; print(sys.base_prefix)"],
    { cwd: native, encoding: 'utf8' },
  ).trim();
  if (realpathSync(prefix) !== realpathSync(join(native, 'python'))) throw Error('Python is not relocatable');
  return version;
}
