import type { Book } from '../../catalogue/format.ts';
import type { PublicBook } from '../bridge.ts';

// The interface's ID for a book of the built-in catalogue starts with this.
export const PUBLIC = 'ia/';
export const toPublicBook = ({ id, ...book }: Book & { n?: number }): PublicBook => ({ ...book, item: id, id: PUBLIC + id });
