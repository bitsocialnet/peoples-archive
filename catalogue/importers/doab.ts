// DOAB / OAPEN open-access book metadata importer (CSV or JSON).
// Imports peer-reviewed open-access books and textbooks carrying open URLs. Runs in Node and browsers.
import { author, language, title } from '../text.ts';
import { endings, isDoi, isOpenUrl, validBook } from '../format.ts';
import type { Book, Format, ListedFile, Rights } from '../format.ts';
import { parseCsvRecords } from './gutenberg.ts';

function shortHash(text: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

export const DOAB_RIGHTS: Rights = {
  basis: 'Open-access scholarly books from DOAB / OAPEN published under Creative Commons or open licenses.',
  country: 'US',
  publishedUpTo: 0,
  license: 'Open Access (CC)',
};

function safeName(text: string, fallback: string): string {
  const cleaned = text
    .normalize('NFC')
    .replace(/[\\/:*?"<>|\p{Cc}\p{Cs}\p{Cf}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 120);
  return cleaned || fallback;
}

function guessFormat(url: string, hint = ''): Format {
  const combined = `${url} ${hint}`.toLowerCase();
  if (combined.includes('epub')) return 'epub';
  if (combined.includes('.txt') || combined.includes('text/plain')) return 'text';
  return 'pdf';
}

function cleanDoi(raw?: string): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw
    .trim()
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')
    .replace(/^doi:\s*/i, '');
  return isDoi(cleaned) ? cleaned : undefined;
}

export function importDoab(input: string, options: { limit?: number } = {}): { books: Book[]; skipped: number } {
  const trimmed = input.trim();
  const rows: Record<string, string>[] = trimmed.startsWith('[')
    ? (JSON.parse(trimmed) as Record<string, unknown>[]).map((r) =>
        Object.fromEntries(Object.entries(r).map(([k, v]) => [k.toLowerCase(), typeof v === 'string' || typeof v === 'number' ? String(v) : ''])),
      )
    : parseCsvRecords(trimmed);

  const books: Book[] = [];
  const seen = new Set<string>();
  let skipped = 0;

  for (const row of rows) {
    if (options.limit && books.length >= options.limit) break;
    const rawTitle = row['dc.title'] || row.title || '';
    const bookTitle = title(rawTitle);
    const pdfUrl = row['bitstream_url'] || row['pdf_url'] || row['oapen.file'] || row['download_url'] || row.url || '';
    const epubUrl = row['epub_url'] || '';
    if (!bookTitle || (!isOpenUrl(pdfUrl) && !isOpenUrl(epubUrl))) {
      skipped++;
      continue;
    }
    const rawId = (row['handle'] || row['id'] || row['dc.identifier.uri'] || '')
      .replace(/^https?:\/\/[^/]+\//i, '')
      .replace(/[^A-Za-z0-9._:/-]/g, '')
      .replace(/\.{2,}/g, '.')
      .replace(/^\/+|\/+$/g, '')
      .slice(0, 80);
    const id = rawId ? `doab:${rawId}` : `doab:${shortHash(`${bookTitle}|${pdfUrl || epubUrl}`)}`;
    if (seen.has(id)) {
      skipped++;
      continue;
    }
    const stem = safeName(bookTitle, id.slice(5));
    const files: ListedFile[] = [];
    if (isOpenUrl(epubUrl)) files.push({ format: 'epub', path: `doab/${stem}.epub`, bytes: 0, url: epubUrl });
    if (isOpenUrl(pdfUrl)) {
      const fmt = guessFormat(pdfUrl, row.format);
      if (!files.some((f) => f.format === fmt)) files.push({ format: fmt, path: `doab/${stem}${endings[fmt]}`, bytes: 0, url: pdfUrl });
    }
    const rawAuthor = (row['dc.contributor.author'] || row['dc.contributor.editor'] || row.author || row.authors || '').split(/[;|]/)[0] ?? '';
    const rawYear = row['dc.date.issued'] || row.year || row.published || '';
    const year = Number(/\b(1[4-9]\d\d|20\d\d)\b/.exec(rawYear)?.[1] ?? 0);
    const rawLang = (row['dc.language'] || row.language || '').split(/[;|]/)[0] ?? '';
    const doi = cleanDoi(row['dc.identifier.doi'] || row.doi);
    const book: Book = {
      id,
      title: bookTitle,
      author: author(rawAuthor),
      volume: '',
      year: year >= 1450 && year <= 2099 ? year : 0,
      language: language(rawLang),
      btih: '',
      formats: files.map((f) => f.format),
      files,
      ...(doi && { doi }),
    };
    if (!validBook(book)) {
      skipped++;
      continue;
    }
    seen.add(id);
    books.push(book);
  }
  return { books, skipped };
}
