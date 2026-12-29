import assert from 'node:assert/strict';
import test from 'node:test';
import type { ListInfo } from '../src/bridge.ts';
import { people } from '../src/lib/format.ts';
import { addressOf, placeAt } from '../src/lib/address.ts';
import { count, onlyKind, sameKind } from '../src/lib/kinds.ts';
import { heldBy, holds, holdsAll, offeredBy, restOf, unread } from '../src/lib/library.ts';
import type { Library } from '../src/lib/library.ts';

test('each kind of file has an address of its own', () => {
  const place = { route: 'browse', kind: 'paper' } as const;
  assert.equal(addressOf(place), '#research');
  assert.deepEqual(placeAt('#research'), place);
  assert.deepEqual(placeAt('#browse'), { route: 'browse', kind: '' });
  assert.deepEqual(placeAt('#sources/example.bso'), { route: 'sources', kind: '' });
  assert.deepEqual(placeAt('#collections/example.bso'), { route: 'sources', kind: '' });
  assert.deepEqual(placeAt('#forum/s/books'), { route: 'forum', kind: '', forum: { tab: 'sections', section: 'books' } });
  assert.deepEqual(placeAt('#forum/c/books.bso/t/Qm123'), { route: 'forum', kind: '', forum: { tab: 'communities', community: 'books.bso', thread: 'Qm123' } });
  assert.deepEqual(placeAt('#about'), { route: 'about', kind: '' });
  assert.deepEqual(placeAt('#faq'), { route: 'faq', kind: '' });
  assert.deepEqual(placeAt('#nowhere'), { route: 'home', kind: '' });
});
test('files are named after their kind, unless they differ', () => {
  assert.equal(sameKind([{ kind: 'music' }, { kind: 'music' }]), 'music');
  assert.equal(sameKind([{}, { kind: 'music' }]), '');
  assert.equal(onlyKind([0, 0, 3, 0, 0, 0]), 'music');
  assert.equal(onlyKind([1, 0, 3, 0, 0, 0]), '');
  assert.deepEqual([count(1, 'music'), count(2, ''), people(1), people(1200)], ['1 recording', '2 files', '1 person', '1,200 people']);
});
test('counts what each collection holds, and what books are still to load', () => {
  const books = { on: true, mixed: false, kinds: [100, 0, 0, 0, 0, 0], ready: 100, count: 500 } as unknown as ListInfo;
  const mixed = { on: true, mixed: true, kinds: [0, 2, 3, 0, 0, 0], ready: 5, count: 5 } as unknown as ListInfo;
  const off = { ...mixed, on: false, kinds: [0, 0, 9, 0, 0, 0] };
  const library = { lists: [books, mixed, off], rows: [], catalogue: { rest: 7 } } as unknown as Library;
  assert.deepEqual([holds(books), holds(mixed), holds(off)], ['book', '', 'music']);
  assert.deepEqual([holdsAll(library), holdsAll({ ...library, lists: [books] })], ['', 'book']);
  assert.deepEqual(heldBy(library), [100, 2, 3, 0, 0, 0]);
  assert.deepEqual(offeredBy(library), [500, 2, 3, 0, 0, 0]);
  // Loading more books brings no more music.
  assert.deepEqual([restOf(library, 'book'), restOf(library, 'music')], [7, undefined]);
  // Three recordings out of ten files don't say what the other seven are.
  const partly = { ...mixed, kinds: [0, 0, 3, 0, 0, 0], ready: 3, count: 10 };
  assert.deepEqual([holds(partly), holds({ ...partly, count: 3 })], ['', 'music']);
  assert.deepEqual([unread([books, mixed, partly], 'film'), unread([books, mixed, partly], 'book')], [[partly], [books, partly]]);
});
