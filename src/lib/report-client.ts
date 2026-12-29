import { placeAt } from './address.ts';

export function pageKind(): string {
  return placeAt(location.hash).kind || placeAt(location.hash).route;
}

export async function connectReporter(signal: AbortSignal) {
  if (import.meta.env.MODE === 'desktop' || window.archive) throw Error('Reports are web only');
  signal.throwIfAborted();
  const { default: PKC } = await import('@pkcprotocol/pkc-js');
  signal.throwIfAborted();
  // Reports never share an identity or storage with the library.
  const pkc = await PKC({
    ipfsGatewayUrls: ['https://ipfsgateway.xyz', 'https://gateway.routing.lol', 'https://gateway.routerofbitsocial.xyz'],
    pubsubKuboRpcClientsOptions: ['https://pubsubprovider.xyz/api/v0', 'https://pubsub.routing.lol/api/v0'],
    kuboRpcClientsOptions: [],
    httpRoutersOptions: [],
    nameResolvers: [],
    resolveAuthorNames: false,
    validatePages: true,
    noData: true,
  });
  pkc.on('error', () => {});
  return { pkc, release: () => pkc.destroy() };
}
