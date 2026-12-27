// Project Gutenberg offline CSV importer (pg_catalog.csv).
// Official feed: https://www.gutenberg.org/cache/epub/feeds/pg_catalog.csv
import { author, language, title } from '../text.ts';
import { validBook } from '../format.ts';
import type { Book, ListedFile, Rights } from '../format.ts';

export const GUTENBERG_FEED = 'https://www.gutenberg.org/cache/epub/feeds/pg_catalog.csv';
export const GUTENBERG_RIGHTS: Rights = {
  basis: 'Project Gutenberg public-domain eBooks. Free to share in the United States; copyright rules in other countries can differ.',
  country: 'US',
  publishedUpTo: 1930,
  license: 'Public Domain (US)',
};

// RFC 4180 CSV parser supporting embedded newlines and escaped quotes.
export function parseCsvRecords(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const input = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quoted) {
      if (ch === '"' && input[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
      continue;
    }
    if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && input[i + 1] === '\n') i++;
      row.push(cell.trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  const [header = [], ...values] = rows;
  const names = header.map((h) => h.trim().toLowerCase());
  return values.map((cols) => Object.fromEntries(names.map((name, idx) => [name, cols[idx] ?? ''])));
}

function safeSlug(text: string, fallback: string): string {
  const cleaned = text
    .normalize('NFC')
    .replace(/[\\/:*?"<>|\p{Cc}\p{Cs}\p{Cf}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 120);
  return cleaned || fallback;
}

export function importGutenbergCsv(csvText: string, options: { limit?: number } = {}): { books: Book[]; skipped: number } {
  const records = parseCsvRecords(csvText);
  const books: Book[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  for (const rec of records) {
    if (options.limit && books.length >= options.limit) break;
    const rawId = rec['text#'] || rec.id || '';
    const type = (rec.type || 'Text').toLowerCase();
    if (!/^\d{1,8}$/.test(rawId) || (type && type !== 'text')) {
      skipped++;
      continue;
    }
    const id = `pg:${rawId}`;
    if (seen.has(id)) {
      skipped++;
      continue;
    }
    const bookTitle = title(rec.title?.replace(/\r?\n+/g, ': '));
    const firstAuthor = (rec.authors ?? '').split(';')[0] ?? '';
    const bookAuthor = author(firstAuthor);
    const firstLang = (rec.language ?? '').split(';')[0]?.trim() ?? '';
    const lang = language(firstLang);
    // Project Gutenberg CSV gives the release date ("Issued"), not original publication year.
    // Leave year as 0 unless a clear 1450..1930 publication year is in the title/record, to avoid misdating classics.
    const issuedYear = Number(/^(\d{4})/.exec(rec.year ?? '')?.[1] ?? 0);
    const fileStem = safeSlug(bookTitle, `pg-${rawId}`);
    const files: ListedFile[] = [
      { format: 'epub', path: `gutenberg/${fileStem}.epub`, bytes: 0, url: `https://www.gutenberg.org/ebooks/${rawId}.epub3.images` },
      { format: 'text', path: `gutenberg/${fileStem}.txt`, bytes: 0, url: `https://www.gutenberg.org/ebooks/${rawId}.txt.utf-8` },
    ];
    const row: Book = {
      id,
      title: bookTitle,
      author: bookAuthor,
      volume: '',
      year: issuedYear >= 1450 && issuedYear <= 2099 ? issuedYear : 0,
      language: lang,
      btih: '',
      formats: ['epub', 'text'],
      files,
    };
    if (!validBook(row)) {
      skipped++;
      continue;
    }
    seen.add(id);
    books.push(row);
  }
  return { books, skipped };
}
