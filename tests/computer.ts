// A computer on a private network on this Mac: the IPFS program that comes with
// the Mac app, and a node that hosts and follows profiles. It only knows a router.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { Kubo } from '../desktop/src/kubo.ts';
import type { Private } from '../desktop/src/kubo.ts';
import type { Host, Told } from '../profiles/host.ts';
import type { Profile } from '../profiles/profile.ts';
import { newPrivateKey, publicKeyOf } from '../talk/key.ts';
import { router } from './router.ts';

// The app replaces this module when it is built.
registerHooks({
  resolve: (name, context, next) =>
    name === 'better-sqlite3' ? { url: new URL('../desktop/src/sqlite.ts', import.meta.url).href, shortCircuit: true } : next(name, context),
});
const { default: PKC } = await import('@pkcprotocol/pkc-js');
const { Host: Hosting } = await import('../profiles/host.ts');
const program = execFileSync('/usr/bin/which', ['ipfs'], { encoding: 'utf8' }).trim();

const running = new Set<Computer>();
const hosted: (() => Promise<void>)[] = [];
export const temp = realpathSync(mkdtempSync(join(tmpdir(), 'pa-profiles-')));
const routing = await router();
export const network: Private = { swarm: randomBytes(32).toString('hex'), peers: [], routers: [routing.address] };
// The same without a secret, for browsers.
export const open: Private = { ...network, swarm: '' };

export class Computer {
  readonly told: Told[] = [];
  readonly kubo: Kubo;
  private hosting: Host | undefined;
  private readonly folder: string;
  private readonly server: string;
  // Some readers run their profile on a server of their own, which is reached at this address.
  constructor(name: string, server = '', only = network) {
    this.server = server;
    this.folder = join(temp, name);
    this.kubo = new Kubo({ program, folder: this.folder, routers: only.routers, port: false, only }, () => assert.fail(name + ' stopped'));
  }
  get host(): Host {
    assert.ok(this.hosting);
    return this.hosting;
  }
  async on(): Promise<this> {
    running.add(this);
    await this.kubo.start();
    const setup = { api: this.kubo.api, data: join(this.folder, 'bitsocial'), server: this.server };
    this.hosting = new Hosting(setup, (told) => this.told.push(told));
    return this;
  }
  async off(): Promise<void> {
    running.delete(this);
    await this.hosting?.close();
    await this.kubo.stop();
  }
  async hears(what: Told['event'], test: (profile: Profile) => boolean): Promise<Told> {
    for (let i = 0; i < 600; i++) {
      const found = this.told.findLast((t) => t.event === what && test(t.profile));
      if (found) return found;
      await pause(100);
    }
    assert.fail(`never heard ${what}`);
  }
}
// A Bitsocial node that takes orders from its owner's apps, next to an IPFS program.
export async function serverOn(computer: Computer): Promise<{ rpc: string; off: () => Promise<void> }> {
  const child = spawn('node', ['cross-app/actor.ts', 'node', computer.kubo.api, join(temp, 'rpc')], {
    cwd: join(import.meta.dirname, '..'),
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  const [line] = (await once(child.stdout, 'data')) as [Buffer];
  const off = async () => {
    if (child.exitCode !== null || child.signalCode) return;
    const gone = once(child, 'exit');
    child.stdin.write('stop\n');
    setTimeout(() => child.kill(), 10_000).unref();
    await gone;
  };
  hosted.push(off);
  return { ...(JSON.parse(line.toString()) as { rpc: string }), off };
}
export async function allOff(): Promise<void> {
  await Promise.all(hosted.map((close) => close().catch(() => {})));
  await Promise.all([...running].map((computer) => computer.off().catch(() => {})));
  routing.close();
  rmSync(temp, { recursive: true, force: true });
}
// A community on that computer, which asks a question before it takes a post.
export async function communityOn({ kubo }: Computer): Promise<string> {
  const pkc = await PKC({
    dataPath: join(temp, 'community-data'),
    kuboRpcClientsOptions: [kubo.api],
    pubsubKuboRpcClientsOptions: [kubo.api],
    nameResolvers: [],
    resolveAuthorNames: false,
    httpRoutersOptions: [],
    ipfsGatewayUrls: [],
    publishInterval: 1000,
  });
  pkc.on('error', () => {});
  const community = await pkc.createCommunity({});
  assert.ok('start' in community);
  community.on('error', () => {});
  await community.edit({
    title: 'Reading Room',
    rules: ['Be kind.'],
    settings: { challenges: [{ name: 'question', options: { question: 'Who keeps the books?', answer: 'readers' } }] },
  });
  await community.start();
  while (!community.updatedAt) await pause(100);
  hosted.push(async () => {
    await community.stop();
    await pkc.destroy();
  });
  return community.publicKey ?? assert.fail();
}
// Somebody new.
export async function newKey(): Promise<{ privateKey: string; author: string }> {
  const privateKey = newPrivateKey();
  return { privateKey, author: await publicKeyOf(privateKey) };
}
export const texts = (profile: Profile): string[] => profile.notes.map((n) => n.text);
let last = Date.now();
export function step(said: string): void {
  console.log(`${((Date.now() - last) / 1000).toFixed(1).padStart(5)} s  ${said}`);
  last = Date.now();
}
