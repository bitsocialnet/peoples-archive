// Serves a build of the web app from this Mac, the way any static host would.
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, normalize } from 'node:path';

export const types: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
};
export async function serve(site: string, catalogue: ReadonlyMap<string, Buffer>): Promise<{ web: Server; address: string }> {
  const web = createServer(({ url = '/' }, response) => {
    const path = normalize(new URL(url, 'http://localhost').pathname);
    const name = path.replace('/catalogue/', '');
    const file = join(site, path === '/' ? 'index.html' : path);
    const data = path.startsWith('/catalogue/') ? catalogue.get(name) : existsSync(file) ? readFileSync(file) : undefined;
    response.writeHead(data ? 200 : 404, { 'content-type': types[extname(path) || '.html'] ?? 'application/octet-stream' }).end(data);
  });
  await new Promise<void>((done) => web.listen(0, '127.0.0.1', done));
  return { web, address: `http://127.0.0.1:${(web.address() as AddressInfo).port}/` };
}
