// Optional, explicitly requested checkout-only companion. The generic PKC
// reader has no dependency on this process or any particular publisher.
import { spawn } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { join, resolve } from 'node:path';
import { sha } from './catalogue.mjs';

export class Trial {
  phase = 'hidden';
  running = null;
  constructor(resources, controller) {
    this.controller = controller;
    this.root = resolve(resources, '../../../../../..');
    this.python = join(this.root, 'local/lab-env/bin/python');
    this.manifest = JSON.parse(readFileSync(join(resources, 'app/trial.json')));
    if (this.ready()) this.phase = 'idle';
  }

  ready() {
    try {
      return (
        this.manifest.root === sha(this.root) &&
        existsSync(this.python) &&
        Object.entries(this.manifest.scripts).every(
          ([file, key]) => sha(readFileSync(join(this.root, file))) === key,
        )
      );
    } catch {
      return false;
    }
  }

  start() {
    const controller = this.controller;
    if (
      this.running ||
      !this.ready() ||
      controller.closing ||
      controller.refreshing ||
      controller.transfer ||
      controller.connection
    )
      return false;
    this.phase = 'directory';
    controller.problem = '';
    controller.update();
    const child = spawn(this.python, ['-IBu', 'desktop/lab/host.py'], {
      cwd: this.root,
      env: {
        PATH: [
          resolve(this.root, this.manifest.bin),
          '/opt/homebrew/bin',
          '/usr/local/bin',
          '/usr/bin',
          '/bin',
        ].join(':'),
        HOME: process.env.HOME,
        TMPDIR: process.env.TMPDIR,
        LANG: 'en_US.UTF-8',
      },
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    const closed = Promise.withResolvers();
    this.running = { child, done: closed.promise };
    child.stdin.on('error', () => {});
    child.on('error', () => {});
    child.once('close', () => {
      this.running = null;
      this.phase = 'idle';
      if (!controller.closing) {
        controller.connection = null;
        controller.problem = 'trial';
        controller.status = controller.indexes.length ? 'cached' : 'offline';
        controller.update();
      }
      closed.resolve();
    });
    createInterface({ input: child.stdout }).on('line', (line) => {
      if (controller.closing) return;
      try {
        const { phase, connection } = JSON.parse(line);
        this.phase = phase;
        if (phase === 'ready') {
          if (!controller.connect(connection)) child.stdin.end();
        } else controller.update();
      } catch {
        child.stdin.end();
      }
    });
    return true;
  }

  async close() {
    if (!this.running) return;
    this.running.child.stdin.end();
    await this.running.done;
  }
}
