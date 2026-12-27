// Narrow pilot. A plain stand-alone URL in text and the link field mean the same thing.
// Never infer a target from a title, year, page label, parent post or address substring.
export type Citing = { link?: unknown; title?: unknown; content?: unknown };
export function citation({ link, title, content }: Citing): number | null {
  const pattern = /^https:\/\/www\.gutenberg\.org\/ebooks\/([1-9]\d{0,8})$/;
  if (link !== undefined && (typeof link !== 'string' || !pattern.test(link))) return null;
  const tokens = [title, content].filter(Boolean).join(' ').split(/\s+/);
  const links = tokens.filter((word) => /https?:/i.test(word)).map((word) => word.replace(/[.,!?]$/, ''));
  if (link) links.push(link);
  const targets = new Set(links.map((url) => pattern.exec(url)?.[1]));
  if (targets.size !== 1 || targets.has(undefined)) return null;
  return Number([...targets][0]);
}
