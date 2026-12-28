import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gutenbergBook, isPublicDomain } from './gutenberg.ts';

const item = { identifier: 'emma00158gut', title: 'Emma', creator: 'Austen, Jane, 1775-1817', language: 'eng', btih: 'A'.repeat(40) };
const note = 'Public domain in the USA.';

test('only books with Gutenberg’s own public-domain note are listed', () => {
  assert.equal(isPublicDomain({ ...item, rights: note }), true);
  assert.equal(isPublicDomain({ ...item, rights: [note] }), true);
  assert.equal(isPublicDomain(item), false);
  assert.equal(isPublicDomain({ ...item, rights: 'Copyrighted. Read the copyright notice inside this book for details.' }), false);
  assert.equal(isPublicDomain({ ...item, rights: [note, 'Copyrighted.'] }), false);
  const book = gutenbergBook({ ...item, rights: note }, ['epub', 'text']);
  assert.deepEqual([book?.title, book?.author, book?.year, book?.btih], ['Emma', 'Jane Austen', 0, 'a'.repeat(40)]);
  assert.equal(gutenbergBook({ ...item, rights: 'Copyrighted.' }, ['epub']), undefined);
  assert.equal(gutenbergBook({ ...item, rights: note }, []), undefined);
  assert.equal(gutenbergBook({ ...item, rights: note, subject: ['Fiction', 'Erotic stories'] }, ['epub']), undefined);
  assert.equal(gutenbergBook({ ...item, rights: note, subject: 'Love stories' }, ['epub'])?.id, item.identifier);
});
