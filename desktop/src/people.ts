// The reader's own profile, and the profiles they follow: what is kept about
// them on this Mac, and the node that runs while there is any.
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { Questions } from '../../catalogue/thread.ts';
import type { Answer } from '../../catalogue/thread.ts';
import type { Hosting, Kept, Setup, Told } from '../../profiles/host.ts';
import { MAX_ABOUT, MAX_NAME, MAX_NOTE } from '../../profiles/profile.ts';
import type { Profile } from '../../profiles/profile.ts';
import type { About, Option, PeopleInfo, Seen, Usage } from '../../src/bridge.ts';
import type { Connections } from '../../src/lib/network.ts';
import { Kubo } from './kubo.ts';
import type { Private } from './kubo.ts';

type Env = {
  // The IPFS program, the host thread, and where everything about profiles is kept.
  program: string;
  thread: string;
  home: string;
  connections: () => Connections;
  changed: () => void;
  only?: Private;
};
type Saved = { own: PeopleInfo['own']; following: { profile: Profile; kept: Kept }[]; options: PeopleInfo['options'] };
type Node = { kubo: Kubo; worker?: Worker; questions?: Questions<Hosting> };
const MAX_FOLLOWED = 200;
const AGAIN = 60_000;
// Looking at a profile starts the node. If nothing else needs it, it stops again.
const IDLE = 5 * 60_000;
const reasons = ['address', 'name', 'unknown', 'timeout', 'other'] as const;
const unwell = (error: unknown) => reasons.find((r) => error instanceof Error && r === error.message) ?? 'worker';
const text = (v: unknown, most: number) => (typeof v === 'string' ? v.trim().slice(0, most) : '');
export const readAbout = (v: unknown): About => {
  const { name, about } = (v ?? {}) as Record<string, unknown>;
  return { name: text(name, MAX_NAME), about: text(about, MAX_ABOUT) };
};
const nothing = (): Saved => ({ own: null, following: [], options: { background: false, login: false, port: false } });

export class People {
  private readonly env: Env;
  private saved = nothing();
  private state: PeopleInfo['node'] = 'off';
  private opening: Promise<Questions<Hosting>> | undefined;
  private node: Node | undefined;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private idle: ReturnType<typeof setTimeout> | undefined;
  // Profiles that were looked at. Only these can be followed.
  private readonly seen = new Map<string, Profile>();

  constructor(env: Env) {
    this.env = env;
  }
  private get list(): string {
    return join(this.env.home, 'people.json');
  }
  // Whoever has this can write as the reader. Only their own account on this Mac may read it.
  private get secret(): string {
    return join(this.env.home, 'profile.key');
  }
  private write(file: string, contents: string): void {
    mkdirSync(this.env.home, { recursive: true, mode: 0o700 });
    writeFileSync(file + '.new', contents, { mode: 0o600 });
    renameSync(file + '.new', file);
  }
  private commit(change: Partial<Saved>): void {
    this.saved = { ...this.saved, ...change };
    this.write(this.list, JSON.stringify(this.saved));
    this.env.changed();
  }
  private show(state: PeopleInfo['node']): void {
    this.state = state;
    this.env.changed();
  }

  start(): void {
    try {
      if (existsSync(this.list)) this.saved = { ...nothing(), ...(JSON.parse(readFileSync(this.list, 'utf8')) as Saved) };
    } catch {}
    if (this.isNeeded) void this.open().catch(() => {});
  }
  view(): PeopleInfo {
    const { own, following, options } = this.saved;
    return { node: this.state, own, following: following.map(({ profile }) => profile), options };
  }
  get options(): PeopleInfo['options'] {
    return this.saved.options;
  }
  private get isNeeded(): boolean {
    return !!this.saved.own || this.saved.following.length > 0;
  }

  private open(server = this.saved.own?.server ?? false): Promise<Questions<Hosting>> {
    clearTimeout(this.retry);
    clearTimeout(this.idle);
    return (this.opening ??= this.begin(server).catch(async (error: unknown) => {
      await this.fail();
      throw error;
    }));
  }
  private async begin(server: boolean): Promise<Questions<Hosting>> {
    const { program, thread, home, only, connections } = this.env;
    this.show('starting');
    const { routers: public_, node: address } = connections();
    const routers = only?.routers ?? public_;
    const stopped = () => {
      if (this.node === node) void this.fail();
    };
    const kubo = new Kubo({ program, folder: join(home, 'node'), routers, port: this.options.port, ...(only && { only }) }, stopped);
    const node: Node = { kubo };
    this.node = node;
    await kubo.start();
    const setup: Setup = { api: kubo.api, data: join(home, 'node/bitsocial'), server: server ? address : '' };
    const worker = new Worker(thread, { workerData: setup });
    const questions = new Questions<Hosting>((question) => worker.postMessage(question));
    Object.assign(node, { worker, questions });
    worker.on('message', (message: Answer | Told) => {
      if ('event' in message) this.hear(message);
      else questions.receive(message);
    });
    worker.on('error', stopped);
    worker.on('exit', stopped);
    for (const { profile, kept } of this.saved.following) await questions.ask('follow', profile.key, kept);
    if (this.saved.own && existsSync(this.secret)) await questions.ask('resume', readFileSync(this.secret, 'utf8'));
    this.show('on');
    return questions;
  }
  private async fail(): Promise<void> {
    await this.shut();
    this.show('failed');
    clearTimeout(this.retry);
    this.retry = setTimeout(() => {
      if (this.isNeeded) void this.open().catch(() => {});
    }, AGAIN);
  }
  // The last version is signed again on the way out, so this takes a moment.
  private async shut(): Promise<void> {
    const { node } = this;
    this.node = undefined;
    this.opening = undefined;
    const { worker, questions, kubo } = node ?? {};
    if (worker) {
      const gone = new Promise((resolve) => worker.once('exit', resolve));
      worker.postMessage('close');
      const late = setTimeout(() => void worker.terminate(), 20_000);
      await gone;
      clearTimeout(late);
    }
    questions?.stop();
    await kubo?.stop();
  }
  private hear(told: Told): void {
    const { own, following } = this.saved;
    if (told.event === 'own') {
      if (own) this.commit({ own: { ...told.profile, server: own.server } });
    } else this.commit({ following: following.map((f) => (f.profile.key === told.profile.key ? { profile: told.profile, kept: told.kept } : f)) });
  }
  // Another router, or an open port, takes a fresh start.
  async restart(): Promise<void> {
    if (!this.node) return;
    await this.shut();
    this.state = 'off';
    if (this.isNeeded) await this.open().catch(() => {});
    else this.env.changed();
  }

  // The key is written down before anything else, so that no profile can exist without it.
  async create(about: About, server: boolean, savedKey?: string): Promise<boolean> {
    const { own } = this.saved;
    if (own || !about.name || (server && !this.env.connections().node)) return false;
    const key = savedKey ?? randomBytes(32).toString('base64');
    this.write(this.secret, key);
    try {
      if (server && this.node) await this.shut();
      const profile = await (await this.open(server)).ask('create', about, key);
      this.commit({ own: { ...profile, server } });
      return true;
    } catch {
      rmSync(this.secret, { force: true });
      return false;
    }
  }
  private async change(work: (host: Questions<Hosting>) => Promise<Profile>): Promise<boolean> {
    const { own } = this.saved;
    if (!own) return false;
    this.commit({ own: { ...(await work(await this.open())), server: own.server } });
    return true;
  }
  edit = (about: About): Promise<boolean> => (about.name ? this.change((host) => host.ask('edit', about)) : Promise.resolve(false));
  post(note: unknown): Promise<boolean> {
    const content = text(note, MAX_NOTE);
    return content ? this.change((host) => host.ask('post', content)) : Promise.resolve(false);
  }
  erase = (cid: string): Promise<boolean> => this.change((host) => host.ask('erase', cid));
  async remove(): Promise<boolean> {
    if (!this.saved.own) return false;
    await (await this.open()).ask('remove');
    rmSync(this.secret, { force: true });
    this.commit({ own: null });
    if (!this.isNeeded) await this.restart();
    return true;
  }

  async look(address: string): Promise<Seen> {
    try {
      const profile = await (await this.open()).ask('look', address.slice(0, 300));
      this.seen.set(profile.key, profile);
      return profile;
    } catch (error) {
      return { reason: unwell(error) };
    } finally {
      clearTimeout(this.idle);
      this.idle = setTimeout(() => {
        if (!this.isNeeded) void this.restart();
      }, IDLE);
    }
  }
  async follow(key: string): Promise<boolean> {
    const { following, own } = this.saved;
    const profile = this.seen.get(key);
    if (!profile || own?.key === key || following.length >= MAX_FOLLOWED || following.some((f) => f.profile.key === key)) return false;
    this.commit({ following: [...following, { profile, kept: { records: {}, files: [] } }] });
    await (await this.open()).ask('follow', key);
    return true;
  }
  async unfollow(key: string): Promise<boolean> {
    this.commit({ following: this.saved.following.filter((f) => f.profile.key !== key) });
    await (await this.open()).ask('unfollow', key);
    if (!this.isNeeded) await this.restart();
    return true;
  }

  async option(name: Option, on: boolean): Promise<boolean> {
    const options = { ...this.options, [name]: on };
    // An app that opens at login without staying in the background would only be in the way.
    if (!options.background) options.login = false;
    this.commit({ options });
    if (name === 'port') await this.restart();
    return true;
  }
  usage = async (): Promise<Usage | false> => (this.state === 'on' && this.node ? this.node.kubo.usage() : false);

  // A small text file, for a person to keep.
  keyFile(): { name: string; text: string } | undefined {
    const { own } = this.saved;
    if (!own || !existsSync(this.secret)) return undefined;
    return {
      name: `${own.name.replace(/[^\p{L}\p{N} ._-]+/gu, ' ').trim() || 'Profile'} key.txt`,
      text: [
        `The key to a People’s Archive profile`,
        '',
        'Name: ' + own.name,
        'Address: ' + own.key,
        'Key: ' + readFileSync(this.secret, 'utf8'),
        '',
        'Anyone who has this key can write as you, and nobody can give you a new one.',
        'Keep it where you keep your passwords. To use it on another Mac, open People',
        'in the app there and choose “Use a key you saved”.',
        '',
      ].join('\n'),
    };
  }
  static keyIn(file: string): string | undefined {
    return /^Key: ([A-Za-z0-9+/]{43}=)\s*$/m.exec(file)?.[1];
  }

  async close(): Promise<void> {
    clearTimeout(this.retry);
    clearTimeout(this.idle);
    await this.shut();
  }
}
