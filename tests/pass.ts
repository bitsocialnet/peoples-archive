// Buys the Curator Pass in Chrome from the real contract, on a chain that only runs here, and votes with it.
// It needs Foundry's anvil, and a checkout of bitsocialnet/mintpass where `yarn hardhat compile` has run:
//
//   MINTPASS=../mintpass corepack yarn test:pass
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import * as playwright from 'playwright-core';
import { createPublicClient, createTestClient, createWalletClient, defineChain, getAddress, http, verifyTypedData } from 'viem';
import type { Abi, Address, Hex, TypedDataDefinition } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { build } from 'vite';
import { CURATOR_PASS } from '../directories/shipped.ts';
import { day } from '../src/lib/format.ts';
import { types } from './site.ts';

const { MINTPASS } = process.env;
if (!MINTPASS) throw Error('Set MINTPASS to a compiled checkout of bitsocialnet/mintpass');
const compiled = (path: string) => JSON.parse(readFileSync(resolve(MINTPASS, 'artifacts/contracts', path), 'utf8')) as { abi: Abi; bytecode: Hex };
const home = resolve(import.meta.dirname, '..');
const screens = join(home, 'local/web-test-screens');
mkdirSync(screens, { recursive: true });
const out = mkdtempSync(join(tmpdir(), 'pa-pass-'));
const limit = setTimeout(() => {
  console.error('The pass test took too long');
  process.exit(1);
}, 100_000);

// Anvil's first two accounts, which are the same on every computer and hold nothing anywhere else.
const reader = privateKeyToAccount('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80');
const poor = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');
const port = 8600 + (process.pid % 300);
const anvil = spawn('anvil', ['--port', String(port), '--chain-id', '1', '--silent'], { stdio: 'ignore' });
process.on('exit', () => {
  anvil.kill();
  rmSync(out, { recursive: true, force: true });
});
const rpc = `http://127.0.0.1:${port}`;
const chain = defineChain({ id: 1, name: 'Local', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: { default: { http: [rpc] } } });
const node = createPublicClient({ chain, transport: http(), pollingInterval: 50 });
const control = createTestClient({ chain, mode: 'anvil', transport: http() });
for (let tries = 0; !(await node.getChainId().catch(() => 0)); tries++) {
  if (tries > 100) throw Error('anvil didn’t start');
  await new Promise((done) => setTimeout(done, 100));
}
const maker = createWalletClient({ account: reader, chain, transport: http() });
const deploy = async (path: string, args: unknown[]): Promise<Address> => {
  const { abi, bytecode } = compiled(path);
  const { contractAddress } = await node.waitForTransactionReceipt({ hash: await maker.deployContract({ abi, bytecode, args }) });
  return contractAddress!;
};
const plans = [
  { duration: 365 * 86400, priceUsdCents: CURATOR_PASS.annualUsd * 100 },
  { duration: 3 * 365 * 86400, priceUsdCents: CURATOR_PASS.threeYearUsd * 100 },
];
// $2,000 for one ETH, so that a year is 0.015 ETH.
const feed = await deploy('test/MockAggregator.sol/MockAggregator.json', [8, 2000_00000000n]);
const sell = (payout: string) => deploy('MintPass.sol/MintPass.json', [CURATOR_PASS.name, CURATOR_PASS.symbol, payout, feed, 10 * 365 * 86400, plans]);
const contract = await sell(CURATOR_PASS.payout);
const elsewhere = await sell('0x' + '9'.repeat(40));
await control.setBalance({ address: poor.address, value: 1000n });

process.env.VITE_TRACKERS = '';
await build({ root: home, mode: 'bare', logLevel: 'error', build: { outDir: out, emptyOutDir: true } });
const server = createServer(({ url = '/' }, response) => {
  const path = new URL(url, 'http://localhost').pathname;
  const file = join(out, path === '/' ? 'index.html' : path.slice(1));
  try {
    response.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream', connection: 'close' }).end(readFileSync(file));
  } catch {
    response.end();
  }
});
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
const site = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;

// The wallet. It starts on another network, as many do.
const wallet = {
  account: reader,
  connected: false,
  chain: 10,
  answer: 'yes' as 'yes' | 'no' | 'later',
  paid: 0,
  signed: [] as { typed: TypedDataDefinition; signature: Hex }[],
};
async function answer(method: string, params: unknown[]): Promise<unknown> {
  if (method === 'eth_accounts') return wallet.connected ? [wallet.account.address] : [];
  if (method === 'eth_chainId') return '0x' + wallet.chain.toString(16);
  if (wallet.answer === 'no') throw Object.assign(Error('User rejected the request.'), { code: 4001 });
  if (method === 'eth_requestAccounts') {
    wallet.connected = true;
    return [wallet.account.address];
  }
  if (method === 'wallet_switchEthereumChain') {
    wallet.chain = Number((params[0] as { chainId: Hex }).chainId);
    return null;
  }
  assert.equal(wallet.chain, 1, method + ' on another network');
  // The reader leaves the wallet's window open.
  if (wallet.answer === 'later') return new Promise(() => {});
  if (method === 'eth_signTypedData_v4') {
    const typed = JSON.parse(params[1] as string) as TypedDataDefinition;
    const signature = await wallet.account.signTypedData(typed);
    wallet.signed.push({ typed, signature });
    return signature;
  }
  if (method === 'eth_sendTransaction') {
    const { to, data, value } = params[0] as { to: Address; data: Hex; value: Hex };
    wallet.paid++;
    return createWalletClient({ account: wallet.account, chain, transport: http() }).sendTransaction({ to, data, value: BigInt(value), gas: 300_000n });
  }
  throw Object.assign(Error('The wallet doesn’t know ' + method), { code: -32601 });
}
const browser = await playwright.chromium.launch({ channel: 'chrome' });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
await context.exposeFunction('askWallet', (method: string, params: unknown[] = []) =>
  answer(method, params).then(
    (result) => ({ result }),
    ({ code, message }: { code?: number; message: string }) => ({ error: { code, message } }),
  ),
);
await context.addInitScript(() => {
  type Asked = { result?: unknown; error?: object };
  const page = globalThis as unknown as { askWallet: (method: string, params?: unknown[]) => Promise<Asked>; ethereum: object; tellWallet: (accounts: string[]) => void };
  const listeners = new Set<(accounts: string[]) => void>();
  page.tellWallet = (accounts) => listeners.forEach((listener) => listener(accounts));
  page.ethereum = {
    request: async ({ method, params }: { method: string; params?: unknown[] }) => {
      const { result, error } = await page.askWallet(method, params);
      if (error) throw error;
      return result;
    },
    on: (name: string, listener: (accounts: string[]) => void) => name === 'accountsChanged' && listeners.add(listener),
    removeListener: (_name: string, listener: (accounts: string[]) => void) => listeners.delete(listener),
  };
});
// The app only speaks to servers over https. Nothing else on the internet answers here.
await context.route(/^https:/, async (route) => {
  if (!route.request().url().startsWith('https://rpc.example/')) return route.abort();
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'content-type': 'application/json' };
  if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
  const { status, body } = await fetch(rpc, { method: 'POST', headers: { 'content-type': 'application/json' }, body: route.request().postData() }).then(
    async (response) => ({
      status: response.status,
      body: await response.text(),
    }),
  );
  return route.fulfill({ status, headers, body });
});
const page = await context.newPage();
page.setDefaultTimeout(10_000);
const errors: string[] = [];
page.on('pageerror', ({ message }) => errors.push(message));
const press = (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' }).click();
const says = (words: string | RegExp) => page.locator('.pass-shop').getByText(words).first().waitFor();
const shot = async (name: string) => {
  await page.locator('.pass-shop').evaluate((shop) => shop.scrollIntoView());
  await page.screenshot({ path: join(screens, `pass-${name}.png`) });
};
const sellFrom = async (address: string) => {
  const field = page.getByLabel('Contract address (ERC-5192)');
  if (!(await field.isVisible())) await page.locator('.pass-page > .technical summary').click();
  await field.fill(address);
  await page.getByLabel('Ethereum server (RPC)').fill('https://rpc.example/');
  await press('Save pass settings');
  await page.getByText('Saved Curator Pass settings.').waitFor();
};
const pass = { address: contract, abi: compiled('MintPass.sol/MintPass.json').abi } as const;
const until = async (owner: Address) =>
  Number(await node.readContract({ ...pass, functionName: 'expiresAt', args: [await node.readContract({ ...pass, functionName: 'tokenOf', args: [owner] })] }));

await page.goto(site + '#forum/pass');
await page.getByRole('heading', { name: /Curator Pass$/, level: 2 }).waitFor();
assert.equal(await page.locator('.pass-shop').count(), 0, 'The pass is on sale before its contract exists');
// A contract that pays somebody else says so.
await sellFrom(elsewhere);
await says(/doesn’t go to the address that the app’s developers named/);
await sellFrom(contract);
await says('Tom and Rinse');
assert.equal(await page.locator('.pass-buy .fit').count(), 0);
await says('0.0150 ETH now');
await says('0.0300 ETH now');
await shot('prices');

// Saying no costs nothing.
wallet.answer = 'no';
await press('Connect your wallet');
await says(/You declined it in your wallet/);
wallet.answer = 'yes';
await press('Connect your wallet');
await says(reader.address);
await page.getByRole('button', { name: 'Donate $30 and get the pass' }).waitFor();
await shot('connected');
wallet.answer = 'no';
await press('Donate $30 and get the pass');
await says(/You declined it in your wallet/);
assert.equal(wallet.paid, 0);

// One year, for the wallet that pays.
wallet.answer = 'yes';
const safe = getAddress(CURATOR_PASS.payout);
await press('Donate $30 and get the pass');
await says('Thank you!');
assert.equal(await node.getBalance({ address: safe }), 15n * 10n ** 15n);
const first = await until(reader.address);
await says(`Its pass is good until ${day(first)}.`);
await shot('bought');

// Three more, with a payment that the network is slow to take. A reload doesn't offer to pay again.
// Another tab that was open before the payment finds out when it is asked to pay too.
const second = await context.newPage();
await second.goto(site + '#forum/pass');
await second.getByRole('button', { name: 'Donate $30 and add one year' }).waitFor();
// While the first tab's wallet window is open, the second one can't open another.
wallet.answer = 'later';
await press('Donate $30 and add one year');
await page.getByRole('button', { name: 'Confirm in your wallet…' }).waitFor();
await second.getByRole('button', { name: 'Donate $30 and add one year' }).click();
await second.getByText(/Your wallet is being asked for this payment already/).waitFor();
wallet.answer = 'yes';
// Closing or reloading a tab lets go.
await page.reload();
await page.getByRole('button', { name: 'Donate $30 and add one year' }).waitFor();
await control.setAutomine(false);
await page.getByRole('radio', { name: /Three years/ }).check();
await press('Donate $60 and add three years');
await says('Your payment is on its way.');
await shot('on-its-way');
await second.getByRole('button', { name: 'Donate $30 and add one year' }).click();
await second.getByText('Your payment hasn’t arrived yet.').waitFor();
await second.close();
await page.reload();
await says('Your payment hasn’t arrived yet.');
assert.equal(await page.locator('.pass-buy .primary').count(), 0);
// Sped up in the wallet, it goes on under another name.
const [{ hash: slow }] = Object.values((await control.getTxpoolContent()).pending).flatMap((sent) => Object.values(sent));
const { nonce, to, input, value, maxFeePerGas } = await node.getTransaction({ hash: slow });
const fee = maxFeePerGas! * 2n;
await maker.sendTransaction({ nonce, to, data: input, value, gas: 300_000n, maxFeePerGas: fee, maxPriorityFeePerGas: fee });
// A server that refuses to search for it leaves a way out.
await page.route('**/*', (route) => (route.request().postData()?.includes('eth_getLogs') ? route.abort() : route.fallback()));
await press('Look again');
await says('The network doesn’t know this payment.');
await page.getByRole('button', { name: 'Start again' }).waitFor();
await page.unroute('**/*');
await control.mine({ blocks: 1 });
await control.setAutomine(true);
await press('Look again');
await says('Thank you!');
assert.equal(await until(reader.address), first + 3 * 365 * 86400);
assert.equal(await node.getBalance({ address: safe }), 45n * 10n ** 15n);
assert.equal(wallet.paid, 2);

// Voting with it. The wallet has gone back to another network in the meantime.
wallet.chain = 10;
const key = '12D3KooW' + 'A'.repeat(44);
await page.locator('.pass-page').getByRole('button', { name: 'Vote', exact: true }).first().click();
await page.getByLabel('Its key').fill(key);
await page.locator('#modal button.primary').click();
await page.locator('#modal .verified-line').waitFor({ timeout: 40_000 });
const [{ typed, signature }] = wallet.signed;
assert.ok(await verifyTypedData({ ...typed, address: reader.address, signature }));
assert.ok(JSON.stringify(typed.message).includes(key));
await shot('voted');
await page.locator('#modal button[aria-label="Close"]').click();

// A payment that ends after the reader has gone on to another account leaves that one's own alone.
const rich = privateKeyToAccount('0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a');
const tell = (address: string) => page.evaluate((to) => (globalThis as unknown as { tellWallet: (accounts: string[]) => void }).tellWallet([to]), address);
await control.setAutomine(false);
await press('Donate $30 and add one year');
await says('Your payment is on its way.');
wallet.account = rich;
wallet.answer = 'later';
await tell(rich.address);
await press('Donate $30 and get the pass');
const asking = page.getByRole('button', { name: 'Confirm in your wallet…' });
await asking.waitFor();
await control.mine({ blocks: 1 });
await control.setAutomine(true);
await page.waitForFunction(() => !Object.keys(localStorage).some((key) => key.startsWith('pass-payment:')));
assert.ok(await asking.isDisabled(), 'The end of one payment let the reader start another one twice');
assert.equal(await page.locator('.pass-buy .verified-line').count(), 0);
wallet.answer = 'yes';
wallet.account = reader;
await tell(reader.address);
await says(reader.address);

// Another account of the same wallet, without a pass and without money. The page hears of it only when it
// asks, and pays nothing until the reader has seen it.
wallet.account = poor;
await press('Donate $30 and add one year');
await says(/Your wallet uses another account now/);
await says(poor.address);
await tell(reader.address);
await says(reader.address);
await tell(poor.address);
await says(poor.address);
await press('Donate $30 and get the pass');
await says(/There isn’t enough ETH in this wallet/);
assert.equal(wallet.paid, 3);
await page.locator('.pass-page').getByRole('button', { name: 'Vote', exact: true }).first().click();
await page.getByLabel('Its key').fill(key);
await page.locator('#modal button.primary').click();
await page.locator('#modal .error', { hasText: 'has no Curator Pass' }).waitFor();
await page.locator('#modal').getByRole('button', { name: 'Get the pass' }).click();
await page.locator('#modal').waitFor({ state: 'hidden' });

await page.setViewportSize({ width: 320, height: 700 });
assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'The page is wider than a small screen');
await shot('small');
assert.deepEqual(errors, []);
console.log('PASS · prices, a purchase, a renewal over a reload, a vote, refusals, and a small screen');
clearTimeout(limit);
await browser.close();
server.close();
anvil.kill();
