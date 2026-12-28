// Pure Bitsocial community address checks (key address or .bso name).
// Kept separate from network.ts so main processes and UI code never pull in pkc-js.
export const isKey = (v: string) => /^12D3KooW[1-9A-HJ-NP-Za-km-z]{44}$/.test(v);
export const isName = (v: string) => /^(?:[a-z0-9-]{1,63}\.)+bso$/.test(v);
