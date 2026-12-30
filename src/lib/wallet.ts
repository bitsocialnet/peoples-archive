import type { EIP1193Provider } from 'viem';

// Browser wallets put themselves on the page under this name. The Mac app has none.
export const walletHere = (): EIP1193Provider | undefined => (globalThis as { ethereum?: EIP1193Provider }).ethereum;
