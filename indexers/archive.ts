// What archive.org says about one of its items, and what its torrent really holds.
import type { Book } from '../catalogue/format.ts';
import { openTorrent } from '../src/lib/torrent.ts';
import { archiveBook } from './make.ts';
import type { ArchiveItem } from './make.ts';

async function get(url: string): Promise<Uint8Array<ArrayBuffer>> {
  for (let attempt = 1; ; attempt++) {
    const reply = await fetch(url, { signal: AbortSignal.timeout(60_000) }).catch(() => undefined);
    if (reply?.ok) return new Uint8Array(await reply.arrayBuffer());
    if (attempt === 3) throw Error(reply ? `archive.org answered ${reply.status}.` : 'archive.org didn’t answer.');
    await new Promise((done) => setTimeout(done, 1500 * attempt));
  }
}
export async function fromArchive(id: string): Promise<Book> {
  const record = JSON.parse(new TextDecoder().decode(await get(`https://archive.org/metadata/${id}`))) as { metadata?: ArchiveItem; files?: { name: string }[] };
  if (!record.metadata) throw Error('archive.org has no such item.');
  if (String(record.metadata['access-restricted-item']) === 'true') throw Error('archive.org only lends this one.');
  const name = `${id}_archive.torrent`;
  if (!record.files?.some((f) => f.name === name)) throw Error('It has no torrent.');
  return archiveBook(await openTorrent(await get(`https://archive.org/download/${id}/${name}`)), record.metadata);
}
