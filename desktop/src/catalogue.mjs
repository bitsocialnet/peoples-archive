import { createHash } from 'node:crypto';
import {
  validateCid,
  validateIdentity,
  verifyHubPost,
} from '../../../modelswarm/src/lib/discussion-client-protocol.ts';
import hash from '../../../modelswarm/node_modules/typestub-ipfs-only-hash/index.js';

export const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
export const MAX_INDEXERS = 24;
const digest = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const label = (v, max) =>
  typeof v === 'string' &&
  v.trim() === v &&
  v.length > 0 &&
  v.length <= max &&
  !/[\p{Cc}\p{Cf}\p{Cs}]/u.test(v);
const int = (v, max, min = 1) => Number.isSafeInteger(v) && v >= min && v <= max;
const check = (ok) => {
  if (!ok) throw Error('Invalid catalogue');
};
const fields = (item, keys) =>
  item &&
  typeof item === 'object' &&
  !Array.isArray(item) &&
  Object.keys(item).length === keys.length &&
  keys.every((k) => Object.hasOwn(item, k));

export function validateDirectory(key) {
  check(typeof key === 'string' && key.length <= 128);
  return validateIdentity(key);
}

// Membership and moderation are read through a trusted, local PKC node. Recheck
// the raw author signature, community, depth, CID and signed fields independently.
export async function readHead(directory, { post, raw }) {
  validateDirectory(directory);
  check(typeof post === 'string' && post.length <= 128);
  const { text, author, timestamp } = await verifyHubPost(raw, post, directory);
  check(timestamp <= Date.now() / 1000 + 300 && text && text.length <= 1024);
  const head = JSON.parse(text);
  check(
    fields(head, ['schema', 'name', 'revision', 'cid', 'bytes', 'sha256', 'count']) &&
      head.schema === 'peoples-archive/index/1' &&
      label(head.name, 60) &&
      int(head.revision, Number.MAX_SAFE_INTEGER) &&
      digest(head.sha256) &&
      int(head.bytes, 192 * 1024) &&
      int(head.count, 256) &&
      typeof head.cid === 'string' &&
      /^Qm[1-9A-HJ-NP-Za-km-z]{44}$/.test(head.cid),
  );
  validateCid(head.cid);
  return { head, author, timestamp, record: { directory, post, raw }, books: [] };
}

function checkBook(b) {
  check(
    fields(b, ['title', 'author', 'year', 'pg', 'bytes', 'sha256', 'v1', 'v2', 'torrent', 'routers']) &&
      label(b.title, 200) &&
      label(b.author, 140) &&
      int(b.year, 9999) &&
      int(b.pg, 99999999) &&
      int(b.bytes, 16 * 1024 * 1024) &&
      digest(b.sha256) &&
      digest(b.v2) &&
      typeof b.v1 === 'string' &&
      /^[a-f0-9]{40}$/.test(b.v1) &&
      typeof b.torrent === 'string' &&
      b.torrent.length > 0 &&
      b.torrent.length <= 65536 &&
      Buffer.from(b.torrent, 'base64').toString('base64') === b.torrent &&
      Array.isArray(b.routers) &&
      int(b.routers.length, 5) &&
      b.routers.every((p) => int(p, 65535, 1024)) &&
      new Set(b.routers).size === b.routers.length,
  );
}

export async function withSnapshot(index, snapshot) {
  const { head, record } = index;
  check(
    typeof snapshot === 'string' &&
      Buffer.byteLength(snapshot) === head.bytes &&
      sha(snapshot) === head.sha256 &&
      (await hash.of(snapshot)) === head.cid,
  );
  const data = JSON.parse(snapshot);
  check(fields(data, ['books']) && Array.isArray(data.books) && data.books.length === head.count);
  const seen = new Set();
  for (const book of data.books) {
    checkBook(book);
    check(!seen.has(book.sha256));
    seen.add(book.sha256);
  }
  return { ...index, record: { ...record, snapshot }, books: data.books, status: 'verified' };
}

export async function restore(record) {
  return withSnapshot(await readHead(record.directory, record), record.snapshot);
}

// Use previously verified bytes only for the exact post still selected by
// the directory. A removal, a new revision or a failed integrity check wins.
export function includeCached(indexes, previous) {
  return indexes.map((index) => {
    if (index.status !== 'unavailable') return index;
    const saved = previous.find(
      (p) =>
        p.author === index.author &&
        p.record.post === index.record.post &&
        p.record.directory === index.record.directory &&
        p.books.length,
    );
    return saved ? { ...saved, status: 'cached' } : index;
  });
}

// Trial routers are ephemeral. When sharing an earlier download, take only
// the bootstrap nodes from a currently selected, byte-identical torrent.
export function matchingSwarm(indexes, book) {
  return indexes
    .flatMap((i) => i.books)
    .find(
      (b) =>
        b.sha256 === book.sha256 &&
        b.v1 === book.v1 &&
        b.v2 === book.v2 &&
        editionKey(b) === editionKey(book),
    );
}

// Author keys, never display names, identify indexers. Decline a fork at the
// highest revision, even if a lower revision is reachable.
export function latest(candidates) {
  const authors = new Map();
  for (const entry of candidates) {
    const { head, author } = entry;
    const last = authors.get(author);
    if (!last || head.revision > last.head.revision) authors.set(author, entry);
    else if (head.revision === last.head.revision && head.sha256 !== last.head.sha256)
      authors.set(author, { ...last, books: [], status: 'conflict' });
  }
  return [...authors.values()].sort((a, b) => a.head.name.localeCompare(b.head.name));
}

// Merge identical claims only. Books sharing a title or a Gutenberg number
// may refer to different bytes. Never move a source onto another edition.
export const editionKey = (b) => sha(JSON.stringify([b.pg, b.year, b.title, b.author, b.sha256, b.bytes]));
export function editions(indexes) {
  const rows = new Map();
  for (const index of indexes) {
    for (const b of index.books) {
      const id = editionKey(b);
      if (!rows.has(id))
        rows.set(id, {
          id,
          pg: b.pg,
          title: b.title,
          author: b.author,
          year: b.year,
          sha256: b.sha256,
          bytes: b.bytes,
          sources: [],
        });
      rows.get(id).sources.push({
        key: index.author,
        name: index.head.name,
        post: index.record.post,
        revision: index.head.revision,
        cid: index.head.cid,
        v1: b.v1,
        v2: b.v2,
        routers: b.routers,
      });
    }
  }
  return [...rows.values()].sort((a, b) => a.title.localeCompare(b.title) || b.year - a.year);
}
