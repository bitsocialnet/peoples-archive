// Which book a message is about.
//
// Only an exact address counts: the item’s page at archive.org, or the torrent
// that has the book. A title, a year or a guess never does.

const item = /^https?:\/\/(?:www\.)?archive\.org\/details\/([A-Za-z0-9][A-Za-z0-9._-]{0,99})(?:[/?#]\S*)?$/;
const torrent = /^magnet:\?xt=urn:btih:([a-f0-9]{40})(?:&x\.book=([1-9]\d{0,4}))?$/;
const own = /^([a-f0-9]{40})(?:\.([1-9]\d{0,4}))?$/;
const sourceId = /^([a-z][a-z0-9-]{1,15}:[A-Za-z0-9._:/-]{1,120})$/;
const openUrn = /^urn:peoples-archive:([a-z][a-z0-9-]{1,15}:[A-Za-z0-9._:/-]{1,120})$/;

const isOpenSourceId = (id: string) => sourceId.test(id) && !id.startsWith('gutenberg:') && !id.includes('..') && !id.includes('://');

// A torrent can hold several books. Magnet links leave `x.` for additions like this one, and other programs skip it.
export function linkOf(id: string): string {
  const [, btih, number] = own.exec(id) ?? [];
  if (btih) return `magnet:?xt=urn:btih:${btih}${number ? '&x.book=' + number : ''}`;
  if (isOpenSourceId(id)) return 'urn:peoples-archive:' + id;
  return 'https://archive.org/details/' + id;
}
// The ID of the book that an address names.
export function bookAt(link: unknown): string | undefined {
  if (typeof link !== 'string' || link.length > 400) return undefined;
  const [, btih, number] = torrent.exec(link) ?? [];
  if (btih) return btih + (number ? '.' + number : '');
  const urn = openUrn.exec(link)?.[1];
  if (urn && isOpenSourceId(urn)) return urn;
  const name = item.exec(link)?.[1];
  return name && !name.includes('..') && !own.test(name) ? name : undefined;
}

export type Citing = { link?: unknown; title?: unknown; content?: unknown };
// A post that links to a book is about it, whatever else it mentions. Without a link of its own,
// its text has to name one book and nothing else.
export function subjectOf({ link, title, content }: Citing): string | undefined {
  const linked = bookAt(link);
  if (linked || link) return linked;
  const words = [title, content]
    .filter((v) => typeof v === 'string')
    .join(' ')
    .split(/\s+/);
  const links = words.filter((word) => /https?:|magnet:|urn:peoples-archive:/i.test(word)).map((word) => bookAt(word.replace(/[.,!?)]$/, '')));
  const books = new Set(links);
  return books.size === 1 ? [...books][0] : undefined;
}
