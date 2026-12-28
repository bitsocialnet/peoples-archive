import assert from 'node:assert/strict';
import test from 'node:test';
import { splitText } from '../src/lib/pages.ts';

const story = ['WALDEN', 'By Henry David Thoreau', 'I went to the woods because I wished to live deliberately.', 'Nothing remarkable happened to me there for a year.'];
const start = (text: string[]) => splitText(text.join('\n\n')).blocks.map((b) => b.text);

test('a scan opens at its title page, after the stamps', () => {
  assert.deepEqual(
    start(['~ i;', 'THE NEW YORK PUBLIC LIBRARY', 'Digitized by the Internet Archive in 2008', 'LIBRARY OF THE\nUNIVERSITY OF CALIFORNIA', ...story]).slice(0, 2),
    story.slice(0, 2),
  );
});
test('a book that mentions a library loses nothing', () => {
  const visit = [
    ...story,
    'He walked to the public library.',
    'The librarian looked up at him.',
    'She was reading, as she always did.',
    'Neither of them spoke to the other.',
  ];
  assert.deepEqual(start(visit), visit);
  // This file says itself where the book starts.
  const marked = splitText(['*** START OF THE PROJECT GUTENBERG EBOOK WALDEN ***', 'The Boston Public Library', ...story].join('\n\n'));
  assert.equal(marked.blocks[0].text, 'The Boston Public Library');
});
test('a chapter keeps its number', () => {
  const chapter = ['I', ...story.slice(2), 'The pond was my neighbour, and I was glad of it.'];
  assert.deepEqual(start(chapter), chapter);
  // Above a title page, the same letter is a smudge.
  assert.deepEqual(start(['I', ...story]), story);
});
