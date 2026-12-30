// The little XML that library feeds need. A feed can be large or broken, and it is read on the main thread, so nothing
// here goes over the same text twice, however many tags are left open.

const NAME = '(?:[\\w-]+:)?';

// What is between each opening and closing tag. Elements of one name don't contain each other.
export function* elements(xml: string, name: string): Generator<string> {
  const opening = new RegExp(`<${NAME}${name}\\b[^<>]*>`, 'i');
  const closing = new RegExp(`</${NAME}${name}>`, 'gi');
  let from = 0;
  for (const { 0: end, index } of xml.matchAll(closing)) {
    const piece = xml.slice(from, index);
    from = index + end.length;
    const start = opening.exec(piece);
    if (start) yield piece.slice(start.index + start[0].length);
  }
}
export const element = (xml: string, name: string): string => elements(xml, name).next().value ?? '';

export function unescapeXml(text: string): string {
  const letter = (code: number) => (code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '');
  return text
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replace(/&#(\d+);/g, (_, n: string) => letter(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => letter(parseInt(h, 16)));
}
// The text inside an element, as a person would read it.
export const plain = (xml: string): string => unescapeXml(xml.replaceAll('<![CDATA[', '').replaceAll(']]>', '').trim());

export function parseAttrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [, k, v1, v2] of tag.matchAll(/(?<![\w:-])([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) out[k.toLowerCase()] = unescapeXml(v1 ?? v2 ?? '');
  return out;
}
