// The IPFS program that comes with the app. It stores profiles and passes them
// on. It only runs for a reader who has a profile or follows one.
import { execFile, spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { promisify } from 'node:util';
import type { Usage } from '../../src/bridge.ts';

// The tests run a network of their own on this Mac, which nobody else can join. Browsers can't use the
// secret that closes it. Without one, the network still only has this Mac's own addresses and router.
export type Private = { swarm: string; peers: string[]; routers: string[] };
type Options = { program: string; folder: string; routers: string[]; port: boolean; only?: Private };
type Config = Record<string, Record<string, unknown>>;
const run = promisify(execFile);

// Where a node meets its first others. They run for the IPFS project, and Kubo leaves its own list out
// when the routing isn't its own.
const first = [
  ...[
    'QmNnooDu7bfjPFoTZYxMNLWUQJyrVwtbZg5gBMjTezGAJN',
    'QmQCU2EcMqAqQPR2i9bChDtGNJchTbq5TbXJJ16u19uLTa',
    'QmbLHAnMoJPWSCR5Zhtx6BHJX9KiKNN6tpvbUcqanj75Nb',
    'QmcZf59bWwK5XFi76CZX8cbJ4BhTzzA3gU1ZjYZcYW3dwt',
  ].map((peer) => '/dnsaddr/bootstrap.libp2p.io/p2p/' + peer),
  '/ip4/104.131.131.82/udp/4001/quic-v1/p2p/QmaCpDMGvV2BGHeYERUEnRQAwe3N8SzbUtfsmvsqQLuvuJ',
];

// Profiles are announced to the Bitsocial routers only. The directory of all IPFS nodes is used to find
// other nodes: behind a home router, this one needs a few of them to pass connections on.
function routing(routers: string[], directory: boolean) {
  const names = routers.toSorted().map((Endpoint, i) => [`HttpRouter${i + 1}`, { Type: 'http', Parameters: { Endpoint } }] as const);
  const [all, none, nodes] = [{ RouterName: 'Bitsocial' }, { RouterName: 'None' }, { RouterName: directory ? 'Directory' : 'None' }];
  return {
    Type: 'custom',
    Methods: { 'find-providers': all, provide: all, 'find-peers': nodes, 'get-ipns': none, 'put-ipns': none },
    Routers: {
      Bitsocial: { Type: 'parallel', Parameters: { Routers: names.map(([RouterName]) => ({ RouterName, IgnoreErrors: true, Timeout: '10s' })) } },
      None: { Type: 'http', Parameters: { Endpoint: 'http://none.invalid' } },
      ...(directory && { Directory: { Type: 'dht', Parameters: { Mode: 'client', AcceleratedDHTClient: false, PublicIPNetwork: true } } }),
      ...Object.fromEntries(names),
    },
  };
}

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  await new Promise((done) => server.close(done));
  return port;
}

export class Kubo {
  api = '';
  private child: ChildProcess | undefined;
  private readonly options: Options;
  private readonly stopped: () => void;
  constructor(options: Options, stopped: () => void) {
    this.options = options;
    this.stopped = stopped;
  }
  private get repo(): string {
    return join(this.options.folder, 'ipfs');
  }
  private get environment(): Record<string, string> {
    return {
      HOME: this.options.folder,
      PATH: '/usr/bin:/bin',
      IPFS_PATH: this.repo,
      IPFS_TELEMETRY: 'off',
      IPFS_CHECK_UPDATE: 'false',
      GOLOG_LOG_LEVEL: 'error',
      ...(this.options.only?.swarm && { LIBP2P_FORCE_PNET: '1', LIBP2P_TCP_MUX: 'false' }),
    };
  }

  private configure(gateway: number): void {
    const file = join(this.repo, 'config');
    const config = JSON.parse(readFileSync(file, 'utf8')) as Config;
    const { routers, port, only } = this.options;
    const set = (part: string, values: object) => {
      config[part] = { ...config[part], ...values };
    };
    // The same port every time, so that a router can be told about it once.
    const [now] = (config.Addresses.Swarm as string[] | undefined) ?? [];
    const own = /\/tcp\/(\d+)$/.exec(now ?? '')?.[1];
    const number = own && own !== '4001' && own !== '0' ? own : String(randomInt(20_000, 60_000));
    const everywhere = [`/ip4/0.0.0.0/tcp/${number}`, `/ip6/::/tcp/${number}`];
    const quick = ['/ip4/0.0.0.0', '/ip6/::'].flatMap((ip) => [`${ip}/udp/${number}/quic-v1`, `${ip}/udp/${number}/quic-v1/webtransport`]);
    const here = ['/ip4/127.0.0.1/tcp/0', ...(only?.swarm ? [] : ['/ip4/127.0.0.1/tcp/0/ws'])];
    // pkc-js reads its own records back through the gateway. Only this Mac can reach it, on another port each time.
    set('Addresses', { API: '/ip4/127.0.0.1/tcp/0', Gateway: `/ip4/127.0.0.1/tcp/${gateway}`, Swarm: only ? here : [...everywhere, ...quick] });
    set('Datastore', { StorageMax: '2GB' });
    set('Pubsub', { Enabled: true });
    set('Ipns', { UsePubsub: true, RecordLifetime: '8760h' });
    set('Discovery', { MDNS: { Enabled: false } });
    set('Swarm', {
      // A profile needs a few connections, not the hundreds that IPFS keeps by default.
      ConnMgr: { Type: 'basic', LowWater: 16, HighWater: 48, GracePeriod: '30s' },
      DisableNatPortMap: !port || !!only,
      RelayService: { Enabled: false },
      ...(only && { RelayClient: { Enabled: false } }),
    });
    // With an open port, this gets the certificate that browsers insist on.
    set('AutoTLS', { Enabled: port && !only });
    config.Bootstrap = (only ? [] : first) as unknown as Config[string];
    if (only) {
      set('AutoConf', { Enabled: false });
      set('DNS', { Resolvers: {} });
      if (only.swarm) writeFileSync(join(this.repo, 'swarm.key'), `/key/swarm/psk/1.0.0/\n/base16/\n${only.swarm}\n`, { mode: 0o600 });
    }
    if (routers.length || !only) {
      config.Routing = routing(routers, !only);
      set('Provide', { DHT: { SweepEnabled: false } });
    }
    writeFileSync(file, JSON.stringify(config, null, 2), { mode: 0o600 });
  }

  async start(): Promise<void> {
    const { program, folder, only } = this.options;
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    if (!existsSync(join(this.repo, 'config'))) await run(program, ['init', '--empty-repo', ...(only ? ['--profile=test'] : [])], { env: this.environment });
    this.configure(await freePort());
    const address = join(this.repo, 'api');
    rmSync(address, { force: true });
    const child = spawn(program, ['daemon', '--migrate', '--enable-gc'], { env: this.environment, stdio: 'ignore' });
    this.child = child;
    child.once('error', () => {});
    child.once('exit', () => {
      if (this.child !== child) return;
      this.child = undefined;
      this.stopped();
    });
    for (let i = 0; i < 300 && this.child && !existsSync(address); i++) await pause(100);
    const at = existsSync(address) && /^\/ip4\/127\.0\.0\.1\/tcp\/(\d+)$/.exec(readFileSync(address, 'utf8').trim());
    if (!at || !this.child) {
      await this.stop();
      throw Error('ipfs');
    }
    this.api = `http://127.0.0.1:${at[1]}/api/v0`;
    for (const peer of only?.peers ?? []) await this.ask('swarm/connect?arg=' + encodeURIComponent(peer));
  }
  private async ask<T>(path: string): Promise<T> {
    const response = await fetch(`${this.api}/${path}`, { method: 'POST', signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw Error('ipfs');
    return (await response.json()) as T;
  }
  async usage(): Promise<Usage> {
    const pid = String(this.child?.pid ?? 0);
    const [{ stdout }, disk, traffic, peers, nat] = await Promise.all([
      run('/bin/ps', ['-o', 'rss=', '-p', pid]),
      this.ask<{ RepoSize: number }>('repo/stat?size-only=true'),
      this.ask<{ TotalIn: number; TotalOut: number }>('stats/bw'),
      this.ask<{ Peers: unknown[] | null }>('swarm/peers'),
      this.ask<{ reachability?: string; Reachability?: string }>('swarm/addrs/autonat').catch(
        () => ({ reachability: '' }) as { reachability?: string; Reachability?: string },
      ),
    ]);
    const reach = (nat.reachability ?? nat.Reachability ?? '').toLowerCase();
    return {
      memory: Number(stdout.trim()) * 1024,
      disk: disk.RepoSize,
      sent: traffic.TotalOut,
      received: traffic.TotalIn,
      peers: peers.Peers?.length ?? 0,
      reach: reach === 'public' || reach === 'private' ? reach : 'unknown',
    };
  }
  async addText(text: string): Promise<string> {
    if (!this.api) throw Error('ipfs');
    const form = new FormData();
    form.append('file', new Blob([text], { type: 'text/plain;charset=utf-8' }), 'data.txt');
    const response = await fetch(`${this.api}/add?pin=true&cid-version=1`, { method: 'POST', body: form, signal: AbortSignal.timeout(60_000) });
    if (!response.ok) throw Error('ipfs');
    const body = (await response.json()) as { Hash?: string };
    if (!body.Hash) throw Error('ipfs');
    return body.Hash;
  }
  async stop(): Promise<void> {
    const { child } = this;
    this.child = undefined;
    if (!child || child.exitCode !== null) return;
    const gone = new Promise((resolve) => child.once('exit', resolve));
    child.kill('SIGINT');
    const late = setTimeout(() => child.kill('SIGKILL'), 10_000);
    await gone;
    clearTimeout(late);
  }
}
