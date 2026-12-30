// The Curator Pass: which contract counts, and what the app makes of a payment. A stand-in answers for the
// Ethereum server and the wallet. tests/pass.ts buys from the real contract.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { decodeFunctionData, encodeAbiParameters, encodeEventTopics, encodeFunctionResult, pad, parseAbi, toHex } from 'viem';
import type { EIP1193Provider, Hex } from 'viem';
import { DirectoryRegistry } from '../directories/registry.ts';
import { CURATOR_PASS } from '../directories/shipped.ts';
import { buy, forgetSent, inTurn, look, problemOf, readOffer, rememberSent, sentBefore } from '../src/lib/pass-purchase.ts';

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
  'function plans() view returns ((uint64 duration, uint128 priceUsdCents)[])',
  'function payout() view returns (address)',
  'event Purchased(address indexed payer, address indexed to, uint256 indexed tokenId, uint256 planId, uint256 paidWei, uint256 expiresAt)',
]);
const purchased = (until: number, payer: Hex = holder) => ({
  address: contract,
  topics: encodeEventTopics({ abi, eventName: 'Purchased', args: { payer, to: holder, tokenId: 1n } }),
  data: encodeAbiParameters([{ type: 'uint256' }, { type: 'uint256' }, { type: 'uint256' }], [0n, 1000n, BigInt(until)]),
});
const real = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = real;
});
type Log = ReturnType<typeof purchased>;
type Told = {
  until?: number;
  plans?: { duration: bigint; priceUsdCents: bigint }[];
  sent?: 'pending' | 'mined' | 'down';
  logs?: Log[];
  search?: 'down';
  status?: string;
  latest?: number;
  minedIn?: number;
};
function chain({ until = 0, plans = [], sent, logs = [], search, status = '0x1', latest = 100, minedIn = 5 }: Told) {
  const searched: number[][] = [];
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    const { id, method, params } = JSON.parse(String(init?.body)) as {
      id: number;
      method: string;
      params: [{ data: Hex; topics: (Hex | null)[]; fromBlock: Hex; toBlock: Hex }];
    };
    const place = { blockHash: pad('0x1'), blockNumber: toHex(minedIn), transactionIndex: '0x0', from: holder, to: contract };
    const written = logs.map((log) => ({ ...log, ...place, address: contract, logIndex: '0x0', transactionHash: hash }));
    let result: unknown = null;
    if (method === 'eth_call') {
      const call = decodeFunctionData({ abi, data: params[0].data });
      const answers = { quote: 1000n, tokenOf: until ? 1n : 0n, expiresAt: BigInt(until), purchase: 1n, plans, payout: holder };
      result = encodeFunctionResult({ abi, functionName: call.functionName, result: answers[call.functionName] } as Parameters<typeof encodeFunctionResult>[0]);
    } else if (method === 'eth_blockNumber') {
      result = toHex(latest);
    } else if (method === 'eth_getLogs') {
      if (search === 'down') return new Response('', { status: 503 });
      const [{ topics, fromBlock, toBlock }] = params;
      searched.push([Number(fromBlock), Number(toBlock)]);
      result = written.filter((log) => minedIn >= Number(fromBlock) && minedIn <= Number(toBlock) && topics.every((topic, i) => !topic || topic === log.topics[i]));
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
        logs: written,
      };
    }
    return new Response(JSON.stringify({ jsonrpc: '2.0', id, result }), { headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return searched;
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
  assert.deepEqual([registry.view().pass.chainId, registry.view().pass.rpcUrl], [1, CURATOR_PASS.rpcUrl]);
});

test('another chain keeps its server when that field is left empty', () => {
  const registry = new DirectoryRegistry({ save: () => {}, changed: () => {} });
  registry.setPassConfig({ contract: another, chainId: 11155111, rpcUrl: 'https://sepolia.example/' });
  registry.setPassConfig({ contract: another, chainId: 11155111, rpcUrl: '' });
  assert.equal(registry.view().pass.rpcUrl, 'https://sepolia.example/');
  registry.setPassConfig({ contract: '', rpcUrl: '' });
  assert.equal(registry.view().pass.rpcUrl, CURATOR_PASS.rpcUrl);
});

test('a payment that ended leaves the record of a newer one alone', () => {
  const kept = new Map<string, string>();
  const storage = {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  };
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
  const older = { hash, block: 4 };
  const newer = { hash: ('0x' + 'b'.repeat(64)) as Hex, block: 9 };
  rememberSent(shop, holder, older);
  rememberSent(shop, holder, newer);
  forgetSent(shop, holder, older);
  assert.deepEqual(sentBefore(shop, holder), newer);
  forgetSent(shop, holder, newer);
  assert.equal(sentBefore(shop, holder), undefined);
});

test('the wallet is asked for one payment at a time', async () => {
  let answer: (value: string) => void = () => {};
  const first = inTurn(shop, holder, () => new Promise<string>((done) => (answer = done)));
  await assert.rejects(
    inTurn(shop, holder, async () => 'twice'),
    (error) => problemOf(error) === 'busy',
  );
  // Another account of the wallet doesn't wait for this one.
  assert.equal(await inTurn(shop, another as Hex, async () => 'other'), 'other');
  answer('paid');
  assert.equal(await first, 'paid');
  assert.equal(await inTurn(shop, holder, async () => 'later'), 'later');
});

test('a page where tabs can’t take turns never asks the wallet to pay', async () => {
  const usual = Object.getOwnPropertyDescriptor(globalThis, 'navigator')!;
  let asked = 0;
  // Browsers leave the locks out on http pages.
  Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });
  try {
    await assert.rejects(
      inTurn(shop, holder, async () => asked++),
      (error) => problemOf(error) === 'unsafe',
    );
  } finally {
    Object.defineProperty(globalThis, 'navigator', usual);
  }
  assert.equal(asked, 0);
});

test('a contract without anything to sell is an error, not an empty form', async () => {
  chain({});
  await assert.rejects(readOffer(shop), /sells nothing/);
  chain({ plans: [{ duration: 31536000n, priceUsdCents: 3000n }] });
  assert.deepEqual((await readOffer(shop)).plans, [{ id: 0, seconds: 31536000, usd: 30, wei: 1000n }]);
});

test('a payment is bought, on its way, cancelled, refused or unknown', async () => {
  const sent = { hash, block: 4 };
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
  // Sped up in the wallet, it has another name, but the contract says who paid.
  chain({ logs: [purchased(500)] });
  assert.deepEqual(await look(shop, holder, sent), { is: 'bought', until: 500 });
  // Somebody else added time to the same pass. That says nothing about this payment.
  chain({ until: 500, logs: [purchased(500, another as Hex)] });
  assert.deepEqual(await look(shop, holder, sent), { is: 'unknown' });
  // It can also arrive days later, further than a server searches at once.
  const searched = chain({ logs: [purchased(500)], latest: 25_000, minedIn: 15_000 });
  assert.deepEqual(await look(shop, holder, sent), { is: 'bought', until: 500 });
  assert.deepEqual(searched, [
    [5, 10_003],
    [10_004, 20_002],
  ]);
  const all = chain({ latest: 25_000 });
  assert.deepEqual(await look(shop, holder, sent), { is: 'unknown' });
  assert.deepEqual(all.at(-1), [20_003, 25_000]);
  // A server that never searches must not keep the reader waiting for good.
  chain({ search: 'down' });
  assert.deepEqual(await look(shop, holder, sent), { is: 'unknown' });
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
    { hash, block: 100 },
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
