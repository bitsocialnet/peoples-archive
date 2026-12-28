// OpenAlex (open-access scholarly works) and arXiv Atom XML importers.
// Only imports works marked open access with a direct HTTPS PDF URL.
import { author, language, title } from '../text.ts';
import { isDoi, isOpenUrl, validBook } from '../format.ts';
import type { Book, ListedFile, Rights } from '../format.ts';

export const OPENALEX_RIGHTS: Rights = {
  basis: 'Open-access scholarly works from OpenAlex with verified open PDF URLs and Creative Commons or public-domain licenses.',
  country: 'US',
  publishedUpTo: 0,
  license: 'Open Access (CC / PD)',
};

export const ARXIV_RIGHTS: Rights = {
  basis: 'Open-access preprints hosted by arXiv under their respective author licenses.',
  country: 'US',
  publishedUpTo: 0,
  license: 'arXiv Open Access',
};

type OpenAlexLocation = { is_oa?: boolean; pdf_url?: string | null; license?: string | null };
type OpenAlexWork = {
  id?: string;
  type?: string | null;
  doi?: string | null;
  title?: string | null;
  display_name?: string | null;
  publication_year?: number | null;
  language?: string | null;
  open_access?: { is_oa?: boolean; oa_url?: string | null };
  best_oa_location?: OpenAlexLocation | null;
  primary_location?: OpenAlexLocation | null;
  authorships?: { author?: { display_name?: string | null } }[];
};

const OPEN_LICENSES = new Set(['cc-by', 'cc-by-sa', 'cc-by-nc', 'cc-by-nc-sa', 'cc-by-nd', 'cc-by-nc-nd', 'cc0', 'public-domain', 'pd', 'mit', 'apache-2.0']);

function safeFileName(text: string, fallback: string): string {
  const cleaned = text
    .normalize('NFC')
    .replace(/[\\/:*?"<>|\p{Cc}\p{Cs}\p{Cf}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 120);
  return cleaned || fallback;
}

function cleanDoi(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  const stripped = raw
    .trim()
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')
    .replace(/^doi:\s*/i, '');
  return isDoi(stripped) ? stripped : undefined;
}

export function importOpenAlex(input: string, options: { requireOpenLicense?: boolean; limit?: number } = {}): { books: Book[]; skipped: number } {
  const trimmed = input.trim();
  let works: OpenAlexWork[] = [];
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed) as { results?: OpenAlexWork[] } | OpenAlexWork;
      works = 'results' in parsed && Array.isArray(parsed.results) ? parsed.results : [parsed as OpenAlexWork];
    } catch {
      works = trimmed
        .split(/\r?\n/)
        .filter((line) => line.trim())
        .map((line) => JSON.parse(line) as OpenAlexWork);
    }
  } else if (trimmed.startsWith('[')) {
    works = JSON.parse(trimmed) as OpenAlexWork[];
  } else {
    works = trimmed
      .split(/\r?\n/)
      .filter((line) => line.trim())
      .map((line) => JSON.parse(line) as OpenAlexWork);
  }

  const books: Book[] = [];
  const seen = new Set<string>();
  let skipped = 0;

  for (const work of works) {
    if (options.limit && books.length >= options.limit) break;
    if (!work.open_access?.is_oa) {
      skipped++;
      continue;
    }
    const loc = work.best_oa_location?.pdf_url ? work.best_oa_location : work.primary_location?.is_oa ? work.primary_location : undefined;
    const pdfUrl = loc?.pdf_url ?? undefined;
    if (!pdfUrl || !isOpenUrl(pdfUrl)) {
      skipped++;
      continue;
    }
    if (options.requireOpenLicense) {
      const lic = (loc?.license ?? '').toLowerCase();
      if (!OPEN_LICENSES.has(lic)) {
        skipped++;
        continue;
      }
    }
    const rawId = (work.id ?? '').replace(/^https?:\/\/openalex\.org\//i, '').replace(/[^A-Za-z0-9._-]/g, '');
    const id = rawId ? `openalex:${rawId}` : '';
    const bookTitle = title(work.title ?? work.display_name ?? '');
    if (!id || !bookTitle || seen.has(id)) {
      skipped++;
      continue;
    }
    const authors = (work.authorships ?? [])
      .map((a) => a.author?.display_name ?? '')
      .filter(Boolean)
      .slice(0, 3);
    const bookAuthor = authors.length > 1 ? authors.join(', ').slice(0, 200) : author(authors[0] ?? '');
    const doi = cleanDoi(work.doi);
    const stem = safeFileName(bookTitle, rawId);
    const files: ListedFile[] = [{ format: 'pdf', path: `openalex/${stem}.pdf`, bytes: 0, url: pdfUrl }];
    const year = typeof work.publication_year === 'number' && work.publication_year >= 1450 && work.publication_year <= 2099 ? work.publication_year : 0;
    const row: Book = {
      id,
      title: bookTitle,
      author: bookAuthor,
      volume: '',
      year,
      language: language(work.language ?? ''),
      btih: '',
      formats: ['pdf'],
      files,
      ...(doi && { doi }),
      ...(work.type !== 'book' && { kind: 'paper' as const }),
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

function xmlTag(xml: string, name: string): string {
  const m = new RegExp(`<(?:[\\w-]+:)?${name}\\b[^>]*>([\\s\\S]*?)</(?:[\\w-]+:)?${name}>`, 'i').exec(xml);
  return m ? m[1].replaceAll('&amp;', '&').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replace(/\s+/g, ' ').trim() : '';
}

export function importArxivAtom(xmlText: string, options: { limit?: number } = {}): { books: Book[]; skipped: number } {
  const books: Book[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  for (const [, entry] of xmlText.matchAll(/<entry\b[^>]*>([\s\S]*?)<\/entry>/gi)) {
    if (options.limit && books.length >= options.limit) break;
    const rawId = xmlTag(entry, 'id');
    const arxivId = /arxiv\.org\/abs\/([A-Za-z0-9._/-]+?)(?:v\d+)?$/i.exec(rawId)?.[1];
    const bookTitle = title(xmlTag(entry, 'title'));
    if (!arxivId || !bookTitle) {
      skipped++;
      continue;
    }
    const id = `arxiv:${arxivId}`;
    if (seen.has(id)) {
      skipped++;
      continue;
    }
    const authors = [...entry.matchAll(/<author\b[^>]*>[\s\S]*?<name>([\s\S]*?)<\/name>[\s\S]*?<\/author>/gi)]
      .map((m) => m[1].replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .slice(0, 3);
    const published = xmlTag(entry, 'published');
    const year = Number(/^(\d{4})/.exec(published)?.[1] ?? 0);
    const doi = cleanDoi(xmlTag(entry, 'doi'));
    const pdfUrl = `https://arxiv.org/pdf/${arxivId}.pdf`;
    const stem = safeFileName(bookTitle, arxivId.replaceAll('/', '-'));
    const row: Book = {
      id,
      title: bookTitle,
      author: authors.join(', ').slice(0, 200),
      volume: '',
      year: year >= 1450 && year <= 2099 ? year : 0,
      language: 'eng',
      btih: '',
      formats: ['pdf'],
      files: [{ format: 'pdf', path: `arxiv/${stem}.pdf`, bytes: 0, url: pdfUrl }],
      ...(doi && { doi }),
      kind: 'paper',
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
