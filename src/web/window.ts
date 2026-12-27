// A part of pkc-js looks for `window` while it loads, and a worker has none.
Object.assign(globalThis, { window: globalThis });
