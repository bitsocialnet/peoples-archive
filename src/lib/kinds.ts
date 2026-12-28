// What the app calls each kind of file. `page` is its address and its icon, and
// `by` is whoever made one.
import { kinds } from '../../catalogue/format.ts';
import type { Kind } from '../../catalogue/format.ts';
import { plural } from './format.ts';

export const kindNames: Record<Kind, { page: 'books' | 'research' | 'music' | 'film' | 'images' | 'software'; tab: string; one: string; many: string; by: string }> = {
  book: { page: 'books', tab: 'Books', one: 'book', many: 'books', by: 'Author' },
  paper: { page: 'research', tab: 'Research', one: 'paper', many: 'papers', by: 'Author' },
  music: { page: 'music', tab: 'Music', one: 'recording', many: 'music', by: 'Artist' },
  film: { page: 'film', tab: 'Film', one: 'film', many: 'films', by: 'Made by' },
  image: { page: 'images', tab: 'Images', one: 'image', many: 'images', by: 'Made by' },
  software: { page: 'software', tab: 'Software', one: 'program', many: 'software', by: 'Made by' },
};
// Without a kind, or with several, they are files.
export const nounOf = (kind: Kind | ''): string => (kind ? kindNames[kind].one : 'file');
export const count = (n: number, kind: Kind | ''): string => plural(n, nounOf(kind));
// The kind of all of these, or nothing if they differ.
export const sameKind = (items: readonly { kind?: Kind }[]): Kind | '' => {
  const [first = 'book', ...others] = new Set(items.map(({ kind }) => kind ?? 'book'));
  return others.length ? '' : first;
};
export const titled = (kind: Kind): string => kindNames[kind].one.replace(/^./, (c) => c.toUpperCase());
// `held` has a number for each kind, in the order of `kinds`.
export const onlyKind = (held: readonly number[]): Kind | '' => {
  const present = kinds.filter((_, i) => held[i]);
  return present.length === 1 ? present[0] : '';
};
