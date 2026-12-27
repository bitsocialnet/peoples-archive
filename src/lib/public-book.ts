import type { Book } from '../../catalogue/format.ts';
import type { FoundBook } from '../../catalogue/shelves.ts';
import type { PublicBook } from '../bridge.ts';

// The interface's ID for a book from a list starts with this.
export const PUBLIC = 'ia/';
// In a list, `files` are the ones a torrent holds. In the interface, they are the saved ones.
export const toPublicBook = ({ id, files, ...book }: Book & Partial<FoundBook>): PublicBook => ({ ...book, ...(files && { listed: files }), item: id, id: PUBLIC + id });
