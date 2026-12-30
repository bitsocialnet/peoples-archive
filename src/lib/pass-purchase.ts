// Buying the Curator Pass with the reader's own Ethereum wallet. The pass is a MintPass, and it goes to the
// wallet that pays, which is also the one that votes. It can't be moved, revoked or refunded.
//
// This brings a large library with it, so the page loads it only when a pass is on sale.
import {
  BaseError,
  ContractFunctionRevertedError,
  InsufficientFundsError,
  TransactionNotFoundError,
  createPublicClient,
  createWalletClient,
  custom,
  defineChain,
  fallback,
  formatEther,
  http,
  isAddressEqual,
  parseEventLogs,
} from 'viem';
import type { Address, Chain, EIP1193Provider, Hex, TransactionReceipt } from 'viem';
import { chainName } from '../../directories/shipped.ts';
import { ethereum } from './network.ts';

const abi = [
  {
    type: 'function',
    name: 'plans',
    stateMutability: 'view',
    inputs: [],
    outputs: [
      {
        type: 'tuple[]',
        components: [
          { name: 'duration', type: 'uint64' },
          { name: 'priceUsdCents', type: 'uint128' },
        ],
      },
    ],
  },
  { type: 'function', name: 'quote', stateMutability: 'view', inputs: [{ name: 'planId', type: 'uint256' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'payout', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] },
  { type: 'function', name: 'tokenOf', stateMutability: 'view', inputs: [{ name: 'owner', type: 'address' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'expiresAt', stateMutability: 'view', inputs: [{ name: 'tokenId', type: 'uint256' }], outputs: [{ type: 'uint256' }] },
  {
    type: 'function',
    name: 'purchase',
    stateMutability: 'payable',
    inputs: [
      { name: 'to', type: 'address' },
      { name: 'planId', type: 'uint256' },
    ],
    outputs: [{ name: 'tokenId', type: 'uint256' }],
  },
  {
    type: 'event',
    name: 'Purchased',
    inputs: [
      { name: 'payer', type: 'address', indexed: true },
      { name: 'to', type: 'address', indexed: true },
      { name: 'tokenId', type: 'uint256', indexed: true },
      { name: 'planId', type: 'uint256' },
      { name: 'paidWei', type: 'uint256' },
      { name: 'expiresAt', type: 'uint256' },
    ],
  },
  { type: 'error', name: 'InvalidPrice', inputs: [{ name: 'answer', type: 'int256' }] },
  { type: 'error', name: 'StalePrice', inputs: [{ name: 'updatedAt', type: 'uint256' }] },
  {
    type: 'error',
    name: 'PrepaidLimitExceeded',
    inputs: [
      { name: 'expiresAt', type: 'uint256' },
      { name: 'limit', type: 'uint256' },
    ],
  },
] as const;

// Where the pass is sold: `Library['directories']['pass']` has all of these.
export type Shop = { contract: string; chainId: number; rpcUrl: string };
export type Plan = { id: number; seconds: number; usd: number; wei: bigint };
export type Offer = { plans: Plan[]; payout: Address };
// A payment that the wallet has sent, and the last block before it.
export type Sent = { hash: Hex; block: number };
export type Outcome =
  | { is: 'bought'; until: number }
  // It may still arrive, so nobody should pay again.
  | { is: 'waiting' }
  // The network doesn't know it: dropped, or replaced by another one in the wallet. Only the wallet can tell.
  | { is: 'unknown' }
  | { is: 'cancelled' }
  | { is: 'failed' };
export type Problem = 'declined' | 'funds' | 'limit' | 'price' | 'switched' | 'busy' | 'unsafe' | 'unsure' | 'other';

const explorers: Record<number, string> = { 1: 'https://etherscan.io', 11155111: 'https://sepolia.etherscan.io' };
export const explorerLink = (chainId: number, kind: 'tx' | 'address', value: string): string => (explorers[chainId] ? `${explorers[chainId]}/${kind}/${value}` : '');
export const ethOf = (wei: bigint): string => Number(formatEther(wei)).toFixed(4);

function chainOf({ chainId, rpcUrl }: Shop): { chain: Chain; urls: string[] } {
  // The readers' other Ethereum servers stand in when the first one is down.
  const urls = [...new Set([rpcUrl, ...(chainId === 1 ? ethereum : [])])];
  const chain = defineChain({
    id: chainId,
    name: chainName(chainId),
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: { default: { http: urls } },
  });
  return { chain, urls };
}
const readerOf = (shop: Shop) => {
  const { chain, urls } = chainOf(shop);
  return createPublicClient({ chain, pollingInterval: 4000, transport: fallback(urls.map((url) => http(url, { retryCount: 1, timeout: 10_000 }))) });
};
const contractOf = ({ contract }: Shop) => ({ address: contract as Address, abi }) as const;

export async function readOffer(shop: Shop): Promise<Offer> {
  const reader = readerOf(shop);
  const contract = contractOf(shop);
  const [plans, payout] = await Promise.all([reader.readContract({ ...contract, functionName: 'plans' }), reader.readContract({ ...contract, functionName: 'payout' })]);
  if (!plans.length) throw Error('This contract sells nothing');
  const prices = await Promise.all(plans.map((_, id) => reader.readContract({ ...contract, functionName: 'quote', args: [BigInt(id)] })));
  return { payout, plans: plans.map(({ duration, priceUsdCents }, id) => ({ id, seconds: Number(duration), usd: Number(priceUsdCents) / 100, wei: prices[id] })) };
}
// When the wallet's pass ends or ended, in seconds, or 0 if it never had one.
export async function readUntil(shop: Shop, wallet: Address): Promise<number> {
  const reader = readerOf(shop);
  const contract = contractOf(shop);
  const token = await reader.readContract({ ...contract, functionName: 'tokenOf', args: [wallet] });
  return token ? Number(await reader.readContract({ ...contract, functionName: 'expiresAt', args: [token] })) : 0;
}

// `ask` lets the wallet show its own window. Without it, only a wallet that already said yes answers.
export async function connect(wallet: EIP1193Provider, ask: boolean): Promise<Address | undefined> {
  const [first] = await wallet.request({ method: ask ? 'eth_requestAccounts' : 'eth_accounts' });
  return first;
}
// Wallets refuse to pay or sign for a chain other than the one they are on.
export async function switchChain(wallet: EIP1193Provider, shop: Shop): Promise<void> {
  const { chain } = chainOf(shop);
  const client = createWalletClient({ chain, transport: custom(wallet) });
  if ((await client.getChainId()) === chain.id) return;
  try {
    await client.switchChain({ id: chain.id });
  } catch (error) {
    // Every wallet knows Ethereum. A test network may have to be added first.
    if (problemOf(error) === 'declined' || chain.id === 1) throw error;
    await client.addChain({ chain });
    await client.switchChain({ id: chain.id });
  }
}

class Switched extends Error {}
// The wallet was asked to pay and answered with something other than a payment or a refusal.
class Unsure extends Error {}
export async function buy(shop: Shop, wallet: EIP1193Provider, holder: Address, plan: number): Promise<Sent> {
  // The pass can't be moved later, so it never goes to a wallet that the reader hasn't seen on the page.
  const now = await connect(wallet, true);
  if (!now || !isAddressEqual(now, holder)) throw new Switched();
  await switchChain(wallet, shop);
  const reader = readerOf(shop);
  const contract = contractOf(shop);
  // The price on the page can be minutes old by now.
  const [price, block] = await Promise.all([reader.readContract({ ...contract, functionName: 'quote', args: [BigInt(plan)] }), reader.getBlockNumber()]);
  const purchase = {
    ...contract,
    account: holder,
    functionName: 'purchase',
    args: [holder, BigInt(plan)],
    // 2% more, in case ETH moves before the payment arrives. The contract sends back what is left.
    value: price + price / 50n,
  } as const;
  // A payment that the contract would refuse still costs its fee, so it never gets to the wallet.
  await reader.simulateContract(purchase);
  try {
    return { hash: await createWalletClient({ chain: chainOf(shop).chain, transport: custom(wallet) }).writeContract(purchase), block: Number(block) };
  } catch (error) {
    throw problemOf(error) === 'other' ? new Unsure(reasonOf(error)) : error;
  }
}

function outcomeOf({ status, logs }: TransactionReceipt, { contract }: Shop, holder: Address): Outcome {
  if (status !== 'success') return { is: 'failed' };
  const bought = parseEventLogs({ abi, eventName: 'Purchased', logs }).find(
    (log) => isAddressEqual(log.address, contract as Address) && isAddressEqual(log.args.to, holder),
  );
  // Another transaction took its place, such as the wallet's own Cancel.
  return bought ? { is: 'bought', until: Number(bought.args.expiresAt) } : { is: 'cancelled' };
}
// What became of a payment, as far as anybody can say now.
export async function look(shop: Shop, holder: Address, { hash, block }: Sent): Promise<Outcome> {
  const reader = readerOf(shop);
  try {
    const { blockNumber } = await reader.getTransaction({ hash });
    return blockNumber === null ? { is: 'waiting' } : outcomeOf(await reader.getTransactionReceipt({ hash }), shop, holder);
  } catch (error) {
    if (!(error instanceof TransactionNotFoundError)) return { is: 'waiting' };
  }
  // Sped up in the wallet, it arrives under another name, so look for a purchase that this wallet paid for since.
  // Anybody can add time to a pass, so a later end alone says nothing. Servers refuse to search many blocks at
  // once, so this goes on in steps of more than a day.
  try {
    const latest = await reader.getBlockNumber();
    for (let from = BigInt(block) + 1n; from <= latest; from += 9_999n) {
      const last = from + 9_998n;
      const bought = await reader.getContractEvents({
        ...contractOf(shop),
        eventName: 'Purchased',
        args: { payer: holder, to: holder },
        fromBlock: from,
        toBlock: latest < last ? latest : last,
        strict: true,
      });
      if (bought.length) return { is: 'bought', until: Number(bought[bought.length - 1].args.expiresAt) };
    }
  } catch {
    // Some servers never search this far. Waiting for them would keep the reader here for good.
  }
  return { is: 'unknown' };
}
export async function wait(shop: Shop, holder: Address, sent: Sent, timeout = 180_000): Promise<Outcome> {
  try {
    return outcomeOf(await readerOf(shop).waitForTransactionReceipt({ hash: sent.hash, timeout }), shop, holder);
  } catch {
    const outcome = await look(shop, holder, sent);
    // It was sent minutes ago at most, and a server may not have heard of it yet.
    return outcome.is === 'unknown' ? { is: 'waiting' } : outcome;
  }
}

export function problemOf(error: unknown): Problem {
  if (error instanceof Switched) return 'switched';
  if (error instanceof Unsure) return 'unsure';
  if (error instanceof Busy) return 'busy';
  if (error instanceof Unsafe) return 'unsafe';
  for (let at = error as { code?: unknown; cause?: unknown } | undefined, depth = 0; at && depth < 8; at = at.cause as typeof at, depth++)
    if (at.code === 4001) return 'declined';
  if (!(error instanceof BaseError)) return 'other';
  if (error.walk((e) => e instanceof InsufficientFundsError) || /insufficient funds/i.test(error.message)) return 'funds';
  const refused = error.walk((e) => e instanceof ContractFunctionRevertedError);
  const name = refused instanceof ContractFunctionRevertedError ? refused.data?.errorName : undefined;
  if (name === 'PrepaidLimitExceeded') return 'limit';
  return name === 'StalePrice' || name === 'InvalidPrice' ? 'price' : 'other';
}
// The one sentence that says what went wrong, without the request that viem adds.
export const reasonOf = (error: unknown): string =>
  error instanceof BaseError ? error.shortMessage : error instanceof Error ? error.message : String((error as { message?: unknown })?.message ?? error);

// A payment on its way outlives the page, so that nobody pays twice after a reload.
const keyOf = ({ chainId, contract }: Shop, holder: Address) => `pass-payment:${chainId}:${contract}:${holder}`.toLowerCase();
export function sentBefore(shop: Shop, holder: Address): Sent | undefined {
  try {
    const { hash, block } = JSON.parse(localStorage.getItem(keyOf(shop, holder)) ?? '{}') as Partial<Sent>;
    return hash && /^0x[0-9a-f]{64}$/i.test(hash) && Number.isSafeInteger(block) ? { hash, block: block! } : undefined;
  } catch {
    return undefined;
  }
}
export function rememberSent(shop: Shop, holder: Address, sent: Sent): void {
  try {
    localStorage.setItem(keyOf(shop, holder), JSON.stringify(sent));
  } catch {
    // Full or blocked. The page still knows, for as long as it is open.
  }
}
class Busy extends Error {}
class Unsafe extends Error {}
// The wallet is asked for one payment at a time, whichever tab asks. The browser lets go when a tab closes.
// Browsers only do this for pages that nobody can change on the way, and no other page should take money.
export async function inTurn<T>(shop: Shop, holder: Address, pay: () => Promise<T>): Promise<T> {
  const { locks } = navigator as { locks?: LockManager };
  if (!locks) throw new Unsafe();
  return (await locks.request(keyOf(shop, holder), { ifAvailable: true }, (lock) => {
    if (!lock) throw new Busy();
    return pay();
  })) as T;
}
// Only this payment: a newer one may have taken its place.
export function forgetSent(shop: Shop, holder: Address, { hash }: Sent): void {
  if (sentBefore(shop, holder)?.hash === hash) localStorage.removeItem(keyOf(shop, holder));
}
