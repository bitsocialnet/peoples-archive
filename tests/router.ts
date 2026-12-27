// A small router of our own for private tests. It keeps who has what, as the public ones do.
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

type Provider = { Schema: string; ID: string; Addrs: string[]; Protocols: string[] };
type Offered = { Providers: { Payload: { Keys: string[]; ID: string; Addrs?: string[] } }[] };

export async function router(): Promise<{ address: string; asked: string[]; forget: (id: string) => void; close: () => void }> {
  const known = new Map<string, Map<string, Provider>>();
  const asked: string[] = [];
  const server = createServer((request, response) => {
    const reply = (value: unknown, status = 200) => response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value));
    const path = request.url?.split('?')[0] ?? '';
    if (request.method === 'GET' && path.startsWith('/routing/v1/providers/')) {
      const cid = path.split('/')[4];
      asked.push(cid);
      reply({ Providers: [...(known.get(cid)?.values() ?? [])] });
    } else if (request.method === 'PUT' && path.startsWith('/routing/v1/providers')) {
      let body = '';
      request.on('data', (part: Buffer) => (body += part.toString()));
      request.on('end', () => {
        const { Providers } = JSON.parse(body) as Offered;
        for (const { Payload } of Providers)
          for (const cid of Payload.Keys) {
            const having = known.get(cid) ?? new Map<string, Provider>();
            known.set(cid, having.set(Payload.ID, { Schema: 'peer', ID: Payload.ID, Addrs: Payload.Addrs ?? [], Protocols: ['transport-bitswap'] }));
          }
        reply({ ProvideResults: Providers.map(() => ({ Schema: 'bitswap', AdvisoryTTL: 86_400_000_000_000 })) });
      });
    } else reply({}, 404);
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return {
    address: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    asked,
    forget: (id) => known.forEach((having) => having.delete(id)),
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}
