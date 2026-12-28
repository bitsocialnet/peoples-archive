// Generic OPDS 2.0 (JSON) and OPDS 1.2 (Atom XML) open-access importer.
// Works with Standard Ebooks, OpenStax, OAPEN, DOAB, Feedbooks Public Domain,
// Calibre-Web, and any institutional OPDS catalog. Runs in Node and browsers.
import { author, language, title } from '../text.ts';
import { endings, isDoi, isOpenUrl, validBook } from '../format.ts';
import type { Book, Format, ListedFile } from '../format.ts';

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

type Opds2Link = { href?: string; type?: string; rel?: string | string[]; properties?: Record<string, unknown> };
type Opds2Contributor = string | { name?: string | Record<string, string> };
type Opds2Publication = {
  metadata?: {
    identifier?: string;
    title?: string | Record<string, string>;
    author?: Opds2Contributor | Opds2Contributor[];
    language?: string | string[];
    published?: string;
    modified?: string;
  };
  links?: Opds2Link[];
};
type Opds2Feed = {
  publications?: Opds2Publication[];
  links?: Opds2Link[];
};

const mimeToFormat: Record<string, Format> = {
  'application/epub+zip': 'epub',
  'application/pdf': 'pdf',
  'text/plain': 'text',
  'application/x-mobipocket-ebook': 'mobi',
  'application/vnd.amazon.ebook': 'azw3',
  'image/vnd.djvu': 'djvu',
  'application/vnd.comicbook+zip': 'cbz',
  'application/vnd.comicbook-rar': 'cbr',
  'application/x-fictionbook+xml': 'fb2',
};

function formatFromLink(href: string, type = ''): Format | undefined {
  const mime = type.split(';')[0].trim().toLowerCase();
  if (mimeToFormat[mime]) return mimeToFormat[mime];
  const clean = href.split(/[?#]/)[0].toLowerCase();
  if (clean.endsWith('.epub')) return 'epub';
  if (clean.endsWith('.pdf')) return 'pdf';
  if (clean.endsWith('.txt')) return 'text';
  if (clean.endsWith('.mobi')) return 'mobi';
  if (clean.endsWith('.azw3')) return 'azw3';
  if (clean.endsWith('.djvu')) return 'djvu';
  if (clean.endsWith('.cbz')) return 'cbz';
  if (clean.endsWith('.fb2')) return 'fb2';
  return undefined;
}

const isAcquisition = (rel?: string | string[]): boolean => {
  const rels = Array.isArray(rel) ? rel : rel ? [rel] : [];
  if (!rels.length) return true;
  return rels.some((r) => r.includes('acquisition/open-access') || r === 'http://opds-spec.org/acquisition' || r === 'acquisition');
};

function resolveHttps(href: string, baseUrl?: string): string | undefined {
  try {
    const resolved = baseUrl ? new URL(href, baseUrl).href : new URL(href).href;
    return isOpenUrl(resolved) ? resolved : undefined;
  } catch {
    return undefined;
  }
}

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

function sourceIdOf(namespace: string, rawId: string | undefined, fallbackKey: string): string {
  const ns =
    namespace
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, '')
      .slice(0, 15) || 'opds';
  const cleaned = (rawId ?? '')
    .replace(/^https?:\/\//i, '')
    .replace(/^urn:/i, '')
    .replace(/[^A-Za-z0-9._:/-]+/g, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/^\/+|\/+$/g, '')
    .slice(0, 100);
  const candidate = cleaned ? `${ns}:${cleaned}` : '';
  if (candidate && !candidate.includes('://') && !candidate.includes('..') && !candidate.endsWith('/')) return candidate;
  return `${ns}:${shortHash(fallbackKey)}`;
}

function extractDoi(raw?: string): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw
    .trim()
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')
    .replace(/^doi:\s*/i, '');
  return isDoi(cleaned) ? cleaned : undefined;
}

function textValue(v: string | Record<string, string> | undefined): string {
  if (!v) return '';
  if (typeof v === 'string') return v;
  return v.en ?? v.eng ?? Object.values(v)[0] ?? '';
}

function authorOf(raw?: Opds2Contributor | Opds2Contributor[]): string {
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const first = list[0];
  if (!first) return '';
  return author(typeof first === 'string' ? first : textValue(first.name));
}

function importOpds2(jsonText: string, options: { namespace?: string; baseUrl?: string; limit?: number } = {}): { books: Book[]; skipped: number; nextUrl?: string } {
  const feed = JSON.parse(jsonText) as Opds2Feed;
  const pubs = Array.isArray(feed.publications) ? feed.publications : [];
  const books: Book[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  const ns = options.namespace ?? 'opds';

  for (const pub of pubs) {
    if (options.limit && books.length >= options.limit) break;
    const meta = pub.metadata ?? {};
    const bookTitle = title(textValue(meta.title));
    if (!bookTitle) {
      skipped++;
      continue;
    }
    const byFormat = new Map<Format, ListedFile>();
    const stem = safeName(bookTitle, 'book');
    for (const link of pub.links ?? []) {
      if (!link.href || !isAcquisition(link.rel)) continue;
      // Skip restricted/paywalled acquisition links.
      const rels = Array.isArray(link.rel) ? link.rel : link.rel ? [link.rel] : [];
      if (rels.some((r) => /\/(?:buy|borrow|subscribe|sample)\b/i.test(r))) continue;
      const format = formatFromLink(link.href, link.type);
      const url = resolveHttps(link.href, options.baseUrl);
      if (!format || !url || byFormat.has(format)) continue;
      byFormat.set(format, { format, path: `${ns}/${stem}${endings[format]}`, bytes: 0, url });
    }
    if (!byFormat.size) {
      skipped++;
      continue;
    }
    const files = [...byFormat.values()];
    const id = sourceIdOf(ns, meta.identifier, `${bookTitle}|${files[0].url}`);
    if (seen.has(id)) {
      skipped++;
      continue;
    }
    const yearMatch = /^(\d{4})/.exec(meta.published ?? '');
    const year = yearMatch ? Number(yearMatch[1]) : 0;
    const doi = extractDoi(meta.identifier);
    const row: Book = {
      id,
      title: bookTitle,
      author: authorOf(meta.author),
      volume: '',
      year: year >= 1450 && year <= 2099 ? year : 0,
      language: language(meta.language),
      btih: '',
      formats: files.map((f) => f.format),
      files,
      ...(doi && { doi }),
    };
    if (!validBook(row)) {
      skipped++;
      continue;
    }
    seen.add(id);
    books.push(row);
  }
  const nextHref = (feed.links ?? []).find((l) => l.rel === 'next' || (Array.isArray(l.rel) && l.rel.includes('next')))?.href;
  const nextUrl = nextHref ? resolveHttps(nextHref, options.baseUrl) : undefined;
  return { books, skipped, nextUrl };
}

function unescapeXml(text: string): string {
  return text
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)));
}

function tagText(xml: string, name: string): string {
  const m = new RegExp(`<(?:[\\w-]+:)?${name}\\b[^>]*>([\\s\\S]*?)</(?:[\\w-]+:)?${name}>`, 'i').exec(xml);
  return m ? unescapeXml(m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim()) : '';
}

function parseAttrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [, k, v1, v2] of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) out[k.toLowerCase()] = unescapeXml(v1 ?? v2 ?? '');
  return out;
}

// OPDS 1.2 Atom XML importer (used by Standard Ebooks, OAPEN, Feedbooks PD, etc.).
function importOpds1Xml(xmlText: string, options: { namespace?: string; baseUrl?: string; limit?: number } = {}): { books: Book[]; skipped: number; nextUrl?: string } {
  const books: Book[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  const ns = options.namespace ?? 'opds';

  for (const [, entry] of xmlText.matchAll(/<entry\b[^>]*>([\s\S]*?)<\/entry>/gi)) {
    if (options.limit && books.length >= options.limit) break;
    const rawTitle = tagText(entry, 'title');
    const bookTitle = title(rawTitle);
    if (!bookTitle) {
      skipped++;
      continue;
    }
    const authorBlock = /<author\b[^>]*>([\s\S]*?)<\/author>/i.exec(entry)?.[1] ?? '';
    const bookAuthor = author(tagText(authorBlock, 'name'));
    const rawId = tagText(entry, 'id') || tagText(entry, 'identifier');
    const rawLang = tagText(entry, 'language');
    const rawDate = tagText(entry, 'issued') || tagText(entry, 'published') || tagText(entry, 'date');
    const yearMatch = /\b(1[4-9]\d\d|20\d\d)\b/.exec(rawDate);
    const byFormat = new Map<Format, ListedFile>();
    const stem = safeName(bookTitle, 'book');

    for (const [linkTag] of entry.matchAll(/<link\b[^>]*\/?>/gi)) {
      const attrs = parseAttrs(linkTag);
      const href = attrs.href;
      const rel = attrs.rel ?? '';
      if (!href || (rel && !rel.includes('acquisition'))) continue;
      if (/\/(?:buy|borrow|subscribe|sample)\b/i.test(rel)) continue;
      const format = formatFromLink(href, attrs.type ?? '');
      const url = resolveHttps(href, options.baseUrl);
      if (!format || !url || byFormat.has(format)) continue;
      byFormat.set(format, { format, path: `${ns}/${stem}${endings[format]}`, bytes: 0, url });
    }
    if (!byFormat.size) {
      skipped++;
      continue;
    }
    const files = [...byFormat.values()];
    const id = sourceIdOf(ns, rawId, `${bookTitle}|${files[0].url}`);
    if (seen.has(id)) {
      skipped++;
      continue;
    }
    const doi = extractDoi(rawId) ?? extractDoi(tagText(entry, 'identifier'));
    const row: Book = {
      id,
      title: bookTitle,
      author: bookAuthor,
      volume: '',
      year: yearMatch ? Number(yearMatch[1]) : 0,
      language: language(rawLang),
      btih: '',
      formats: files.map((f) => f.format),
      files,
      ...(doi && { doi }),
    };
    if (!validBook(row)) {
      skipped++;
      continue;
    }
    seen.add(id);
    books.push(row);
  }
  const head = xmlText.split(/<entry\b/i)[0] ?? '';
  let nextUrl: string | undefined;
  for (const [linkTag] of head.matchAll(/<link\b[^>]*\/?>/gi)) {
    const attrs = parseAttrs(linkTag);
    if (attrs.rel === 'next' && attrs.href) {
      nextUrl = resolveHttps(attrs.href, options.baseUrl);
      break;
    }
  }
  return { books, skipped, nextUrl };
}

export function importOpds(text: string, options: { namespace?: string; baseUrl?: string; limit?: number } = {}): { books: Book[]; skipped: number; nextUrl?: string } {
  const trimmed = text.trimStart();
  return trimmed.startsWith('{') ? importOpds2(trimmed, options) : importOpds1Xml(trimmed, options);
}
