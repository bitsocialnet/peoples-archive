// The Curator Pass: which contract counts, and what the app makes of a payment. A stand-in answers for the
// Ethereum server and the wallet. tests/pass.ts buys from the real contract.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { decodeFunctionData, encodeAbiParameters, encodeEventTopics, encodeFunctionResult, pad, parseAbi, toHex } from 'viem';
import type { EIP1193Provider, Hex } from 'viem';
import { DirectoryRegistry } from '../directories/registry.ts';
import { CURATOR_PASS } from '../directories/shipped.ts';
import { buy, look, problemOf } from '../src/lib/pass-purchase.ts';

const contract = '0x13d41d6B8EA5C86096bb7a94C3557FCF184491b9';
const another = '0x' + '2'.repeat(40);
const holder = ('0x' + '1'.repeat(40)) as Hex;
const hash = ('0x' + 'a'.repeat(64)) as Hex;
const shop = { contract, chainId: 11155111, rpcUrl: 'https://rpc.example/' };

// Written out again here, so that a slip in the app's own copy shows.
const abi = parseAbi([
  'function quote(uint256 planId) view returns (uint256)',
  'function tokenOf(address owner) view returns (uint256)',
  'function expiresAt(uint256 tokenId) view returns (uint256)',
  'function purchase(address to, uint256 planId) payable returns (uint256)',
  'event Purchased(address indexed payer, address indexed to, uint256 indexed tokenId, uint256 planId, uint256 paidWei, uint256 expiresAt)',
]);
const purchased = (until: number) => ({
  address: contract,
  topics: encodeEventTopics({ abi, eventName: 'Purchased', args: { payer: holder, to: holder, tokenId: 1n } }),
  data: encodeAbiParameters([{ type: 'uint256' }, { type: 'uint256' }, { type: 'uint256' }], [0n, 1000n, BigInt(until)]),
});
const real = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = real;
});
function chain({ until = 0, sent, logs = [], status = '0x1' }: { until?: number; sent?: 'pending' | 'mined' | 'down'; logs?: object[]; status?: string }) {
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    const { id, method, params } = JSON.parse(String(init?.body)) as { id: number; method: string; params: [{ data: Hex }] };
    const place = { blockHash: pad('0x1'), blockNumber: '0x5', transactionIndex: '0x0', from: holder, to: contract };
    let result: unknown = null;
    if (method === 'eth_call') {
      const call = decodeFunctionData({ abi, data: params[0].data });
      const answers = { quote: 1000n, tokenOf: until ? 1n : 0n, expiresAt: BigInt(until), purchase: 1n };
      result = encodeFunctionResult({ abi, functionName: call.functionName, result: answers[call.functionName] });
    } else if (method === 'eth_getTransactionByHash') {
      if (sent === 'down') return new Response('', { status: 503 });
      if (sent) result = { hash, nonce: '0x0', value: '0x0', gas: '0x0', type: '0x2', ...place, ...(sent === 'pending' && { blockNumber: null, blockHash: null }) };
    } else if (method === 'eth_getTransactionReceipt') {
      result = {
        transactionHash: hash,
        status,
        type: '0x2',
        gasUsed: '0x1',
        cumulativeGasUsed: '0x1',
        ...place,
        logs: logs.map((log) => ({ ...log, ...place, address: contract, logIndex: '0x0', transactionHash: hash })),
      };
    }
    return new Response(JSON.stringify({ jsonrpc: '2.0', id, result }), { headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
}

test('the contract that comes with the app counts, until the reader names another one', () => {
  const pass = { ...CURATOR_PASS, contract };
  const open = (saved: object | undefined, shipped = pass) => {
    let text = '';
    const registry = new DirectoryRegistry({ save: () => {}, changed: () => {}, pass: shipped });
    registry.load(saved && JSON.stringify({ version: 1, ...saved }));
    text = registry.text;
    return { registry, text, now: registry.view().pass };
  };
  // Everybody who opened the app before the pass was on sale has an empty address saved.
  const early = open(undefined, CURATOR_PASS);
  assert.equal(early.now.contract, '');
  const onSale = open(JSON.parse(early.text) as object).now;
  assert.deepEqual([onSale.contract, onSale.chainId, onSale.isCustom], [contract, 1, false]);
  // Settings of a test network don't stay behind on Ethereum.
  const tested = open({ passContract: '', passChainId: 84532, passRpcUrl: 'https://sepolia.example/' }).now;
  assert.deepEqual([tested.chainId, tested.rpcUrl], [1, CURATOR_PASS.rpcUrl]);
  assert.equal(open({ passContract: '', passChainId: 1, passRpcUrl: 'https://mine.example/' }).now.rpcUrl, 'https://mine.example/');
  // A contract that the reader chose stays, and leaving it empty goes back.
  const { registry, now } = open({ passContract: another, passChainId: 11155111, passRpcUrl: 'https://sepolia.example/' });
  assert.deepEqual([now.contract, now.chainName, now.rpcUrl, now.isCustom], [another, 'Sepolia', 'https://sepolia.example/', true]);
  assert.ok(registry.setPassConfig({ contract: '', chainId: 11155111, rpcUrl: 'https://sepolia.example/' }));
  assert.deepEqual(registry.view().pass.contract, contract);
  assert.equal(registry.view().pass.chainId, 1);
});

test('a payment is bought, on its way, cancelled, refused or unknown', async () => {
  const sent = { hash, before: 100 };
  chain({ sent: 'mined', logs: [purchased(500)] });
  assert.deepEqual(await look(shop, holder, sent), { is: 'bought', until: 500 });
  chain({ sent: 'pending' });
  assert.deepEqual(await look(shop, holder, sent), { is: 'waiting' });
  // Another transaction of the same wallet took its place.
  chain({ sent: 'mined' });
  assert.deepEqual(await look(shop, holder, sent), { is: 'cancelled' });
  chain({ sent: 'mined', status: '0x0' });
  assert.deepEqual(await look(shop, holder, sent), { is: 'failed' });
  chain({ until: 100 });
  assert.deepEqual(await look(shop, holder, sent), { is: 'unknown' });
  // Sped up in the wallet, it has another name, but the pass lasts longer now.
  chain({ until: 500 });
  assert.deepEqual(await look(shop, holder, sent), { is: 'bought', until: 500 });
  // A server that is down doesn't make a payment unknown.
  chain({ sent: 'down', until: 100 });
  assert.deepEqual(await look(shop, holder, sent), { is: 'waiting' });
});

test('a wallet pays for itself only, and an unclear answer is not a refusal', async () => {
  chain({ until: 100 });
  const asked: { to: string; value: string }[] = [];
  const wallet = (account: string, pay: () => unknown) =>
    ({
      request: async ({ method, params }: { method: string; params: [{ to: string; value: string }] }) => {
        if (method === 'eth_requestAccounts') return [account];
        if (method === 'eth_chainId') return toHex(shop.chainId);
        if (method !== 'eth_sendTransaction') return null;
        asked.push(params[0]);
        return pay();
      },
    }) as unknown as EIP1193Provider;
  assert.deepEqual(
    await buy(
      shop,
      wallet(holder, () => hash),
      holder,
      0,
    ),
    { hash, before: 100 },
  );
  // 2% more than the price, and the contract returns what is left.
  assert.deepEqual([asked[0].to.toLowerCase(), BigInt(asked[0].value)], [contract.toLowerCase(), 1020n]);
  const refused = (account: string, error: unknown) =>
    buy(
      shop,
      wallet(account, () => Promise.reject(error)),
      holder,
      0,
    ).then(
      () => 'paid',
      (reason: unknown) => problemOf(reason),
    );
  assert.equal(await refused(another, {}), 'switched');
  assert.equal(asked.length, 1);
  assert.equal(await refused(holder, { code: 4001, message: 'User rejected the request.' }), 'declined');
  assert.equal(await refused(holder, { code: -32603, message: 'insufficient funds for gas * price + value' }), 'funds');
  assert.equal(await refused(holder, { code: -32603, message: 'The connection was lost' }), 'unsure');
});
