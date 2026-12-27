import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { author, book, language, misdated, title } from './build.ts';
import { SCHEMA, decodePart, encodePart, readManifest, validBook } from './format.ts';
import type { Book } from './format.ts';

const item = {
  identifier: 'rayseasternstar00parmgoog',
  title: 'Rays from the eastern star /',
  creator: 'Parmelee, H. J',
  year: 1901,
  language: 'English',
  btih: '91e127c5341f6ca17909ac475f40533782edf335',
};

test('library records become readable books', () => {
  assert.deepEqual(book(item, ['pdf', 'text']), {
    id: item.identifier,
    title: 'Rays from the eastern star',
    author: 'H. J. Parmelee',
    volume: '',
    year: 1901,
    language: 'eng',
    btih: item.btih,
    formats: ['pdf', 'text'],
  });
  assert.equal(author('Shelley, Mary Wollstonecraft, 1797-1851'), 'Mary Wollstonecraft Shelley');
  assert.equal(author('Wells, H. G. (Herbert George), 1866-1946'), 'H. G. Wells');
  assert.equal(author('Tennyson, Alfred Tennyson, Baron, 1809-1892'), 'Alfred Tennyson, Baron');
  assert.equal(author('Marcus Aurelius, Emperor of Rome, 121-180'), 'Marcus Aurelius, Emperor of Rome');
  assert.equal(author('Newton, Isaac, Sir, 1642-1727'), 'Sir Isaac Newton');
  assert.equal(author('Zürich , Zürich'), 'Zürich');
  assert.equal(author(['Homer', 'Pope, Alexander']), 'Homer');
  assert.equal(author(undefined), '');
  assert.equal(title('[Poems] '), 'Poems');
  assert.equal(title('Revised catalogue ..'), 'Revised catalogue');
  assert.equal(title('x'.repeat(400)).length, 300);
  assert.deepEqual(['English', 'fr', 'ger', 'und', ['lat', 'eng']].map(language), ['eng', 'fre', 'ger', '', 'lat']);
});

test('a book whose record contradicts its year is left out', () => {
  const wrong = [
    { title: 'Friday Mornings, 1941-1944', year: 1807 },
    { volume: '1945', year: 1663 },
    { identifier: 'actsresolvespass1945mass', year: 1663 },
    { identifier: 'smithsonianmisce821931smit', year: 1862 },
    { creator: 'Todd, David P. (David Peck), 1855-1939', year: 1807 },
    { creator: ['Horace', 'Smith, Jane, 1925-'], year: 1900 },
  ];
  for (const change of wrong) assert.equal(misdated({ ...item, ...change }), true, JSON.stringify(change));
  const right = [
    {},
    { identifier: 'b21931987' },
    { title: 'Poems of 1899', year: 1900 },
    { title: 'Looking backward, 2000-1887', year: 1888, expected: true },
    { creator: 'Shelley, Mary Wollstonecraft, 1797-1851', year: 1831 },
    { creator: 'Tacitus, Cornelius, 55-120', year: 1720 },
  ];
  for (const { expected = false, ...change } of right) assert.equal(misdated({ ...item, ...change }), expected, JSON.stringify(change));
});

test('parts survive a round trip and refuse anything malformed', () => {
  const rows = [book(item, ['pdf', 'text']), { ...book(item, ['pdf', 'text']), id: 'b22011950', title: 'Emma', btih: 'f'.repeat(40) }];
  const text = encodePart(rows);
  assert.deepEqual(decodePart(text, 2), rows);
  assert.throws(() => decodePart(text, 3));
  const change = (fn: (data: Record<keyof Book | 'extra', unknown[]>) => void) => {
    const data = JSON.parse(text) as Record<keyof Book | 'extra', unknown[]>;
    fn(data);
    return JSON.stringify(data);
  };
  assert.throws(() =>
    decodePart(
      change((d) => (d.extra = [])),
      2,
    ),
  );
  assert.throws(() =>
    decodePart(
      change((d) => (d.id[0] = '../../etc/passwd')),
      2,
    ),
  );
  assert.throws(() =>
    decodePart(
      change((d) => (d.btih[0] = 'short')),
      2,
    ),
  );
  assert.throws(() =>
    decodePart(
      change((d) => d.title.pop()),
      2,
    ),
  );
  assert.equal(validBook({ ...rows[0], year: 1000 }), false);
  assert.equal(validBook({ ...rows[0], title: 'a\u0000b' }), false);
});

test('a manifest must account for every part', () => {
  const data = gzipSync(encodePart([book(item, ['pdf', 'text'])]));
  const part = { sha256: createHash('sha256').update(data).digest('hex'), bytes: data.length, count: 1 };
  const manifest = {
    schema: SCHEMA,
    name: 'Test',
    about: '',
    created: '2026-12-27',
    rights: { basis: 'Test', country: 'US', publishedUpTo: 1930 },
    count: 1,
    parts: [part],
    covers: [],
    withdrawn: [],
  };
  assert.equal(readManifest(JSON.stringify(manifest)).count, 1);
  for (const change of [
    { count: 2 },
    { parts: [] },
    { parts: [part, part], count: 2 },
    { parts: [{ ...part, path: '/etc/passwd' }] },
    { rights: { basis: 'Only this' } },
    { covers: [{ sha256: part.sha256, bytes: 10, first: 0, count: 1 }] },
    { parts: [{ ...part, cid: 'https://example.org' }] },
    { withdrawn: ['x'] },
    { schema: 'peoples-archive/index/1' },
  ])
    assert.throws(() => readManifest(JSON.stringify({ ...manifest, ...change })), JSON.stringify(change));
});
