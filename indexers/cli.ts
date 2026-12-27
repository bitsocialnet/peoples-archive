// Makes a book list, checks it, and posts it to a community. See README.md.
//
//   corepack yarn indexer make  <folder> --name "My list" <books…>
//   corepack yarn indexer check <folder>
//   corepack yarn indexer post  <folder> --to <community> [--at https://…/]
//   corepack yarn indexer take-back <post> --to <community>
import { randomUUID } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { gunzipSync } from 'node:zlib';
import { imageType } from '../catalogue/covers.ts';
import { MAX_PART_TEXT, decodePart, readManifest } from '../catalogue/format.ts';
import type { Book } from '../catalogue/format.ts';
import { defaults, isNode, readerTrackers } from '../src/lib/network.ts';
import { MAX_TORRENT, openTorrent } from '../src/lib/torrent.ts';
import type { Torrent } from '../src/lib/torrent.ts';
import { archiveBook, booksIn, listOf, postOf, readCsv, stemOf, torrentOf, writeCsv } from './make.ts';
import type { ArchiveItem, Details, Made } from './make.ts';
import { verdicts } from './fit.ts';
import type { Asked } from '../src/bridge.ts';
import { newPrivateKey, publicKeyOf } from '../talk/key.ts';
import { Network, isKey, isName, keyOf } from './network.ts';
import type { Step } from './network.ts';
import { getManifest, getPack, getPart, isPlace, readPost } from './post.ts';

const usage = `Make a list of books and post it, so that others can add you as an indexer.

  make <folder> --name "My list" <books…>   Write a list to a folder
      Books can be archive.org links or item names, .torrent files, folders with
      books, or .txt files with one of these per line.
      --about "…"         What is in it, in a sentence
      --withdraw <id>     Hide this torrent for everyone who follows the list
  check <folder>                            Read a list back and count its books
  post <folder> --to <community>            Post it to a Bitsocial community
      --at https://…/     Where you put the folder, if the list is too long for a post
  take-back <post> --to <community>         Take a post back

  --key <file>    Your key. The default is ~/.peoples-archive/indexer.key
  --node ws://…   Post through your own Bitsocial node
`;
type Key = { privateKey: string; author: string };
class Stop extends Error {}
const stop = (why: string): never => {
  throw new Stop(why);
};
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    name: { type: 'string' },
    about: { type: 'string', default: '' },
    withdraw: { type: 'string', multiple: true, default: [] },
    to: { type: 'string', default: '' },
    at: { type: 'string', multiple: true, default: [] },
    key: { type: 'string', default: join(homedir(), '.peoples-archive/indexer.key') },
    node: { type: 'string', default: '' },
  },
});
const say = (text = '') => process.stdout.write(text + '\n');
const count = (n: number, what: string) => `${n.toLocaleString('en')} ${what}${n === 1 ? '' : 's'}`;

const lines = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
async function ask(question: string): Promise<string> {
  process.stdout.write(question + ' ');
  const { done, value } = (await lines.next()) as { done?: boolean; value: string };
  return done ? stop('No answer.') : value.trim();
}

// Archive.org's own record of an item, and its torrent.
async function get(url: string): Promise<Uint8Array<ArrayBuffer>> {
  for (let attempt = 1; ; attempt++) {
    const reply = await fetch(url, { signal: AbortSignal.timeout(60_000) }).catch(() => undefined);
    if (reply?.ok) return new Uint8Array(await reply.arrayBuffer());
    if (attempt === 3) throw Error(reply ? `archive.org answered ${reply.status}.` : 'archive.org didn’t answer.');
    await new Promise((done) => setTimeout(done, 1500 * attempt));
  }
}
async function fromArchive(id: string): Promise<Book> {
  const record = JSON.parse(new TextDecoder().decode(await get(`https://archive.org/metadata/${id}`))) as { metadata?: ArchiveItem; files?: { name: string }[] };
  if (!record.metadata) throw Error('archive.org has no such item.');
  if (String(record.metadata['access-restricted-item']) === 'true') throw Error('archive.org only lends this one.');
  const name = `${id}_archive.torrent`;
  if (!record.files?.some((f) => f.name === name)) throw Error('It has no torrent.');
  return archiveBook(await openTorrent(await get(`https://archive.org/download/${id}/${name}`)), record.metadata);
}

// A picture next to a book, with the same name. It has to be small, because readers get many at once.
const MAX_COVER = 60_000;
function coverIn(folder: string, book: Book, leave: (what: string, why: string) => void): Uint8Array | undefined {
  // A torrent's paths start with the name of the folder it was made from.
  const stem = join(dirname(folder), stemOf(book.files![0]));
  const file = ['.jpg', '.jpeg', '.png', '.webp'].map((ending) => stem + ending).find((f) => existsSync(f));
  if (!file) return undefined;
  const data = readFileSync(file);
  if (data.length <= MAX_COVER && imageType(data)) return data;
  leave(file, `a cover has to be a JPEG, PNG or WebP picture of at most ${MAX_COVER / 1000} KB. About 200 pixels wide is enough.`);
  return undefined;
}

const isBookFile = /\.(?:epub|pdf|txt|mobi|azw3|djvu|cbz|cbr|fb2)$/i;
async function pack(folder: string, target: string): Promise<Torrent> {
  const files = readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile() && isBookFile.test(f.name) && !f.name.startsWith('.'))
    .map((f) => relative(folder, join(f.parentPath, f.name)).split(sep).join('/'))
    .sort()
    .map((path) => ({ path, bytes: statSync(join(folder, path)).size }));
  if (!files.length) throw Error('It has no books in it.');
  async function* blocks() {
    for (const { path } of files) yield* createReadStream(join(folder, path)) as AsyncIterable<Uint8Array>;
  }
  const raw = await torrentOf(basename(folder), files, blocks(), readerTrackers);
  if (raw.length > MAX_TORRENT) throw Error('It has too many files for one torrent. Split it into several folders.');
  const file = join(target, basename(folder) + '.torrent');
  writeFileSync(file, raw);
  say(`Made ${file}. Open it in a BitTorrent program, choose ${dirname(folder)} as its folder, and keep it running.`);
  return openTorrent(new Uint8Array(raw));
}

async function make(target: string, given: string[]): Promise<void> {
  const name = values.name ?? stop('Give the list a name: --name "My list"');
  mkdirSync(target, { recursive: true });
  const sheet = join(target, 'books.csv');
  const known = new Map(existsSync(sheet) ? readCsv(readFileSync(sheet, 'utf8')).map((row) => [row.file, { ...row } as Details]) : []);
  const wanted = given.flatMap((g) => (/\.txt$/i.test(g) && existsSync(g) ? readFileSync(g, 'utf8').split('\n') : [g])).flatMap((line) => line.trim() || []);
  const books = new Map<string, Book>();
  const covers = new Map<string, Uint8Array>();
  const details: Details[] = [];
  let left = 0;
  const leave = (what: string, why: string) => {
    left++;
    say(`Left out ${what}: ${why}`);
  };
  const one = async (what: string): Promise<void> => {
    const isLocal = existsSync(what);
    if (!isLocal) {
      const id = /^(?:https:\/\/archive\.org\/(?:details|download)\/)?([A-Za-z0-9][\w.-]{0,99})(?:[/?#].*)?$/.exec(what)?.[1];
      if (!id) throw Error('This is not a file, a folder or an archive.org item.');
      const book = await fromArchive(id);
      books.set(book.id, book);
      return;
    }
    const file = realpathSync(what);
    if (target === file || target.startsWith(file + sep)) throw Error('The list can’t be inside the folder of books.');
    const torrent = statSync(file).isDirectory()
      ? await pack(file, target)
      : await openTorrent(new Uint8Array(readFileSync(file))).catch(() => stop(`${what} is not a torrent that the app can use. It needs a v1 torrent.`));
    if (torrent.closed) throw Error('It is a private torrent, so other readers could never find it.');
    const found = booksIn(torrent, known);
    for (const book of found.books) {
      books.set(book.id, book);
      const cover = statSync(file).isDirectory() ? coverIn(file, book, leave) : undefined;
      if (cover) covers.set(book.id, cover);
    }
    details.push(...found.details);
    for (const path of found.skipped) leave(path, 'its name or its details can’t be used.');
    if (!found.books.length) throw Error('It has no books in it.');
  };
  // A few at a time, to go easy on archive.org.
  const queue = [...new Set(wanted)];
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
        const what = next;
        await one(what).catch((error: unknown) =>
          error instanceof Stop ? stop(error.message) : leave(what, error instanceof Error ? error.message : 'unknown problem'),
        );
      }
    }),
  );
  if (!books.size) stop('There is nothing to list.');
  const order = [...books.values()];
  const made = listOf(
    order,
    { name, about: values.about, created: new Date().toISOString().slice(0, 10), withdrawn: values.withdraw },
    order.map(({ id }) => covers.get(id)),
  );
  for (const old of readdirSync(target)) if (/\.(?:part|covers)$/.test(old)) rmSync(join(target, old));
  for (const { sha256: digest, data } of made.covers) writeFileSync(join(target, digest + '.covers'), data);
  for (const { sha256: digest, data } of made.parts) writeFileSync(join(target, digest + '.part'), data);
  writeFileSync(join(target, 'manifest.json'), made.manifest);
  if (details.length) {
    writeFileSync(sheet, writeCsv(details));
    say(`Check the titles, authors, years and languages in ${sheet}. If you correct any, run this again.`);
  }
  say(`${count(order.length, 'book')} listed in ${target}${left ? `, ${left} left out` : ''}.`);
  const fits = !!(await postOf(made, []));
  if (covers.size)
    say(`${count(covers.size, 'cover')} added. Readers only see ${covers.size === 1 ? 'it' : 'them'} if you put this folder on a website, and post it with --at.`);
  say(
    fits
      ? covers.size
        ? 'Without covers, the list fits in a post and doesn’t need a website.'
        : 'The list fits in a post, so you don’t need a website.'
      : 'The list is too long for a post. Put this folder on a website, and post it with --at.',
  );
}

function open(folder: string): Pick<Made, 'manifest' | 'parts'> & { books: Book[] } {
  const file = join(folder, 'manifest.json');
  if (!existsSync(file)) stop(`There is no list in ${folder}.`);
  const manifest = readFileSync(file, 'utf8');
  const books: Book[] = [];
  const parts = readManifest(manifest).parts.map(({ sha256: digest, count: rows }) => {
    const data = readFileSync(join(folder, digest + '.part'));
    books.push(...decodePart(gunzipSync(data, { maxOutputLength: MAX_PART_TEXT }).toString('utf8'), rows));
    return { sha256: digest, data };
  });
  return { manifest, parts, books };
}
async function check(folder: string): Promise<void> {
  const made = open(folder);
  const { name, count: total } = readManifest(made.manifest);
  const formats = new Map<string, number>();
  for (const book of made.books) for (const format of book.formats) formats.set(format, 1 + (formats.get(format) ?? 0));
  say(`${name}: ${count(total, 'book')}. ${[...formats].map(([format, n]) => `${format} ${n.toLocaleString('en')}`).join(', ')}.`);
  for (const { title, author, year } of made.books.slice(0, 5)) say(`  ${title}${author && ', ' + author}${year ? ', ' + year : ''}`);
  say((await postOf(made, [])) ? 'It fits in a post.' : 'It needs a website: post it with --at.');
}

// Everything a reader's app would fetch, fetched the way a web page would.
async function reachable(content: string): Promise<void> {
  const post = readPost(content);
  for (const place of post.at ?? []) {
    if (!place.startsWith('https:')) continue;
    const reply = await fetch(place + 'manifest.json', { headers: { origin: 'https://example.org' } }).catch(() => stop(`${place} didn’t answer.`));
    if (reply.headers.get('access-control-allow-origin') !== '*')
      stop(`${place} doesn’t let other websites read its files, so the web app couldn’t use it. It has to send “access-control-allow-origin: *”. GitHub Pages does.`);
    const alone = { ...post, at: [place] } as typeof post;
    const none = { text: () => Promise.reject(Error('network')) };
    const manifest = readManifest(await getManifest(alone, none).catch(() => stop(`${place}manifest.json is not the one in your folder. Upload the folder again.`)));
    for (const i of manifest.parts.keys())
      await getPart(alone, manifest, i, none).catch(() => stop(`Part ${i + 1} at ${place} is missing or different. Upload the folder again.`));
    for (const each of manifest.covers) await getPack(alone, each).catch(() => stop(`Some covers at ${place} are missing or different. Upload the folder again.`));
    say(`${place} has the whole list.`);
  }
}
async function keyIn(file: string): Promise<Key> {
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')) as Key;
  const privateKey = newPrivateKey();
  const key: Key = { privateKey, author: await publicKeyOf(privateKey) };
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(file, JSON.stringify(key), { mode: 0o600, flag: 'wx' });
  say(`Made a key for you: ${file}. Keep a copy somewhere safe. Without it you can’t update your lists, and anyone who gets it can post as you.`);
  return key;
}
async function answersTo(asked: Asked[]): Promise<string[]> {
  const answers: string[] = [];
  for (const { type, text } of asked) {
    if (type.startsWith('image/')) {
      const file = join(tmpdir(), `challenge-${randomUUID()}.${type.slice(6).replace(/\W.*/, '')}`);
      writeFileSync(file, Buffer.from(text, 'base64'));
      answers.push(await ask(`The community asks what this picture says: ${file}\nAnswer:`));
    } else if (type.startsWith('url/')) {
      await ask(`The community wants you to open this page: ${text}\nPress Return when you are done.`);
      answers.push('');
    } else answers.push(await ask(`The community asks: ${text}\nAnswer:`));
  }
  return answers;
}
// Hands something to the community, answers what it asks, and says what came of it.
async function publish(first: (network: Network) => Promise<Step>): Promise<string> {
  const network = new Network({ node: values.node, routers: defaults.routers });
  try {
    let step = await first(network);
    while ('asked' in step) step = await network.answer(await answersTo(step.asked));
    if ('refused' in step) stop(`The community refused it: ${step.refused || 'no reason given'}`);
    return 'cid' in step ? step.cid : '';
  } catch (error) {
    throw error instanceof Error && error.message === 'timeout'
      ? new Stop('The community didn’t answer. The person who runs it may be offline, so try again later.')
      : error;
  } finally {
    await network.close();
  }
}
async function publisher(): Promise<{ to: string; key: Key }> {
  const named = values.to.toLowerCase();
  if (!isKey(values.to) && !isName(named)) stop('Say where: --to <community address>');
  if (!isNode(values.node)) stop('A node’s address starts with ws://localhost or wss://.');
  const to = isKey(values.to) ? values.to : await keyOf(named).catch(() => stop(`${named} couldn’t be looked up.`));
  const key = await keyIn(resolve(values.key));
  return { to, key };
}
// Say what is different about this community. Whoever posts decides what to do about it.
async function look(to: string): Promise<void> {
  const network = new Network({ node: values.node, routers: defaults.routers });
  try {
    const { title, fit } = await network.community(to);
    say(`${title || to}: ${verdicts[fit.kind]}. ${fit.why}`);
    for (const note of fit.notes) say('  Note: ' + note);
    if (fit.rules.length) say('  Its rules:\n' + fit.rules.map((rule, i) => `    ${i + 1}. ${rule}`).join('\n'));
  } catch {
    say('The community’s settings couldn’t be read, so the tool can’t say whether it takes book lists.');
  } finally {
    await network.close();
  }
}
async function sure(question: string): Promise<void> {
  if (!/^y(?:es)?$/i.test(await ask(question + ' Type yes to go on:'))) stop('Nothing was posted.');
}

async function post(folder: string): Promise<void> {
  for (const place of values.at)
    if (!isPlace(place)) stop(`${place} can’t be used. It has to be a folder that starts with https:// and ends with /, or ipfs: and an address.`);
  const made = open(folder);
  const content = (await postOf(made, values.at)) ?? stop('This list is too long for a post. Put the folder on a website and add --at https://…/');
  await reachable(content);
  const { name, count: total } = readManifest(made.manifest);
  const { to, key } = await publisher();
  say(`Your indexer key is ${key.author}. Give it to people, so they can tell your lists from someone else’s.`);
  await look(to);
  await sure(`Post “${name}” with ${count(total, 'book')} to ${values.to}? Everyone will be able to see it, and copies can stay around after you take it back.`);
  const cid = await publish((network) => network.say(to, { title: `${name}: ${count(total, 'book')}`, text: content }, { ...key, name: '' }));
  say(`Posted. Its address is ${cid}`);
  say(`People can add it in the app under Indexers, with this community: ${values.to}`);
}
async function takeBack(cid: string): Promise<void> {
  const { to, key } = await publisher();
  await sure(`Take ${cid} back? Readers’ apps stop showing its books when they next check.`);
  await publish((network) => network.takeBack(to, cid, key));
  say('Taken back.');
}

const [command, target = '', ...rest] = positionals;
try {
  if (!target || !['make', 'check', 'post', 'take-back'].includes(command)) say(usage);
  else if (command === 'make') await make(resolve(target), rest);
  else if (command === 'check') await check(resolve(target));
  else if (command === 'post') await post(resolve(target));
  else await takeBack(target);
  process.exit(0);
} catch (error) {
  process.stderr.write((error instanceof Error ? error.message : String(error)) + '\n');
  process.exit(1);
}
