import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodePart, readManifest } from '../catalogue/format.ts';
import { openTorrent } from '../src/lib/torrent.ts';
import { isFeed, isFeedState, itemsInFeed, readItems } from './feed.ts';
import { Lists } from './lists.ts';
import { torrentOf } from './make.ts';
import { unpackPart } from './publish.ts';
import { openLink } from './source.ts';

const page = 'https://torrents.example/rss?key=secret';
const item = (body: string) => `<item><title>One</title>${body}</item>`;
const rss = (...items: string[]) =>
  `<?xml version="1.0"?><rss version="2.0"><channel><title>Old &amp; Rare</title><link>https://torrents.example/</link>${items.join('')}</channel></rss>`;
const made = async (name: string, closed = false) => {
  async function* blocks() {
    yield new TextEncoder().encode(name.padEnd(18));
  }
  const data = await torrentOf(name, [{ path: `${name}.cbz`, bytes: 18 }], blocks(), []);
  // A private torrent says so in the part that its ID is made from.
  const raw = closed ? Buffer.from(data.toString('latin1').replace('12:piece length', '7:privatei1e12:piece length'), 'latin1') : data;
  return { data: new Uint8Array(raw), btih: (await openTorrent(new Uint8Array(raw))).btih };
};

test('finds the torrent of each item, however a site writes it', () => {
  const [a, b, c, d, e] = ['a', 'b', 'c', 'd', 'e'].map((letter) => letter.repeat(40));
  const text = rss(
    item('<link>https://torrents.example/1.torrent</link>'),
    item(`<link>https://torrents.example/view/2</link><enclosure url="/download/2?x=1&amp;y=2" type="application/x-bittorrent" length="1"/>`),
    item(`<link><![CDATA[magnet:?xt=urn:btih:${a}&dn=Three&tr=udp://x]]></link>`),
    item(`<link>https://torrents.example/view/4</link><infohash>${b}</infohash>`),
    item(`<link>https://torrents.example/5.torrent</link><nyaa:infoHash>${c.toUpperCase()}</nyaa:infoHash>`),
    item(`<torznab:attr name="infohash" value="${d}" />`),
    item(`<description>&lt;a href="magnet:?xt=urn:btih:${e}&amp;dn=x"&gt;Get it&lt;/a&gt;</description>`),
    item('<link>https://torrents.example/news/hello</link>'),
    // Not somewhere on the internet.
    item('<link>http://torrents.example/8.torrent</link>'),
    item('<link>https://192.168.1.1/9.torrent</link>'),
    item('<link>https://localhost/10.torrent</link>'),
  );
  assert.equal(isFeed(text), true);
  const { name, items } = itemsInFeed(text, page);
  assert.equal(name, 'Old & Rare');
  assert.deepEqual(
    items.map(({ btih, url }) => [btih, url]),
    [
      [undefined, 'https://torrents.example/1.torrent'],
      [undefined, 'https://torrents.example/download/2?x=1&y=2'],
      [a, undefined],
      [b, undefined],
      [c, 'https://torrents.example/5.torrent'],
      [d, undefined],
      [e, undefined],
    ],
  );
  assert.equal(isFeed('<feed xmlns="http://www.w3.org/2005/Atom"><entry><link type="application/epub+zip" href="a.epub"/></entry></feed>'), false);
  const many = rss(...Array.from({ length: 300 }, (_, i) => item(`<link>https://torrents.example/${i}.torrent</link>`)));
  assert.equal(itemsInFeed(many, page).items.length, 200);
});

test('opens each torrent once, and leaves what nobody answers for later', async () => {
  const [emma, walden, closed] = await Promise.all([made('Emma'), made('Walden'), made('Members', true)]);
  const asked: string[] = [];
  const pages: Record<string, Uint8Array<ArrayBuffer>> = { 'https://torrents.example/emma.torrent': emma.data, 'https://torrents.example/closed.torrent': closed.data };
  const tools = {
    fetch: ((url: string) => (asked.push(url), Promise.resolve(pages[url] ? new Response(pages[url]) : new Response('', { status: 403 })))) as unknown as typeof fetch,
    ask: (btih: string) => (asked.push(btih), btih === walden.btih ? Promise.resolve(walden.data) : Promise.reject(Error('timeout'))),
  };
  const text = rss(
    item('<link>https://torrents.example/emma.torrent</link>'),
    item(`<link>https://torrents.example/walden.torrent</link><infohash>${walden.btih}</infohash>`),
    item('<link>https://torrents.example/closed.torrent</link>'),
    item(`<infohash>${'f'.repeat(40)}</infohash>`),
  );
  const first = await readItems(text, page, tools, new Set(), 5000);
  assert.deepEqual([first.books.map((b) => b.title).toSorted(), first.skipped, first.waiting, first.seen.length], [['Emma', 'Walden'], 1, 1, 3]);
  asked.length = 0;
  const second = await readItems(text, page, tools, new Set(first.seen), 5000);
  assert.deepEqual([second.books, asked], [[], ['f'.repeat(40)]]);
  // Somebody who waits gets what is there in time.
  const slow = await readItems(text, page, { ...tools, ask: () => new Promise(() => {}) }, new Set(), 50);
  assert.deepEqual([slow.books.map((b) => b.title), slow.waiting], [['Emma'], 2]);
});

test('a source from a feed grows with it, and keeps the link to itself', async (t) => {
  const [emma, walden, dune] = await Promise.all([made('Emma'), made('Walden'), made('Persuasion')]);
  const link = (name: string) => item(`<link>https://torrents.example/${name}.torrent</link>`);
  const pages: Record<string, BodyInit> = { [page]: rss(link('emma')), 'https://torrents.example/emma.torrent': emma.data, 'https://torrents.example/walden.torrent': walden.data, 'https://torrents.example/dune.torrent': dune.data }; // prettier-ignore
  const fetcher = ((url: string) => Promise.resolve(pages[url] ? new Response(pages[url]) : new Response('', { status: 404 }))) as unknown as typeof fetch;
  const kept = new Map<string, Uint8Array<ArrayBuffer>>();
  let saved = '';
  const start = (lists?: string) => {
    const made = new Lists({
      search: () => {},
      openNetwork: () => ({ ask: () => Promise.reject(Error('unused')), close: () => {} }),
      kept: {
        get: (sha) => Promise.resolve(kept.get(sha)),
        put: (sha, data) => Promise.resolve(void kept.set(sha, data)),
        drop: (sha) => Promise.resolve(void kept.delete(sha)),
      },
      save: (name, text) => void (name === 'lists' && (saved = text)),
      me: () => undefined,
      read: () => Promise.reject(Error('none')),
      changed: () => {},
      fetch: fetcher,
    });
    made.start(lists ? { lists } : {});
    return made;
  };
  // The app may still be busy with the last look, so it looks more than once.
  const grows = async (count: number) => {
    for (let i = 0; i < 200 && now().count !== count; i++) {
      await lists.check();
      await new Promise((next) => setTimeout(next, 5));
    }
    assert.equal(now().count, count);
  };
  let lists = start();
  t.after(() => lists.close());
  const opened = await openLink(page, fetcher);
  assert.ok(opened.kind === 'books' && isFeedState(opened.feed));
  assert.deepEqual([opened.name, opened.waiting, opened.books.map((b) => b.title)], ['Old & Rare', 0, ['Emma']]);
  const added = await lists.addBooks({ name: opened.name, about: '', books: opened.books, feed: opened.feed });
  assert.ok(added.ok);
  const now = () => lists.view().lists[0];
  assert.deepEqual([now().count, now().local, now().feed?.url], [1, true, page]);

  // Something new, also after the app was closed. What the feed no longer names stays.
  pages[page] = rss(link('walden'));
  await grows(2);
  lists.close();
  lists = start(saved);
  pages[page] = rss(link('dune'), link('walden'));
  await grows(3);
  assert.equal(kept.size, 1, 'the old parts are gone');
  const manifest = readManifest(lists.following.manifestOf(now().key)!);
  const titles = decodePart(await unpackPart(kept.get(manifest.parts[0].sha256)!), 3).map((b) => b.title);
  assert.deepEqual(titles.toSorted(), ['Emma', 'Persuasion', 'Walden']);

  // Off is off, and the same feed again is the same source.
  await lists.turn(now().key, false);
  pages[page] = rss(link('emma'), item('<link>https://torrents.example/new.torrent</link>'));
  pages['https://torrents.example/new.torrent'] = (await made('Middlemarch')).data;
  await lists.check();
  await new Promise((next) => setTimeout(next, 50));
  assert.deepEqual([now().count, now().on], [3, false]);
  const again = await openLink(page, fetcher);
  assert.ok(again.kind === 'books');
  await lists.addBooks({ name: 'Another name', about: '', books: again.books, feed: again.feed });
  assert.deepEqual(lists.view().lists.map((l) => [l.name, l.count, l.on]), [['Old & Rare', 4, true]]); // prettier-ignore
  // A copy, or a post in a community, never has the link. It can be personal.
  const copy = await lists.mirror(now().key);
  assert.ok(copy.files.every((file) => !new TextDecoder().decode(file.data).includes('secret')));
  lists.close();
});

test('a feed without an answer says so', async () => {
  const pages: Record<string, string> = {
    [page]: rss(item('<link>https://torrents.example/gone.torrent</link>')),
    'https://torrents.example/news': rss(item('<link>https://torrents.example/hello</link>')),
  };
  const fetcher = ((url: string) => Promise.resolve(pages[url] ? new Response(pages[url]) : new Response('', { status: 404 }))) as unknown as typeof fetch;
  assert.deepEqual(await openLink(page, fetcher), { kind: 'error', reason: 'feed' });
  assert.deepEqual(await openLink('torrents.example/news', fetcher), { kind: 'error', reason: 'empty' });
});
