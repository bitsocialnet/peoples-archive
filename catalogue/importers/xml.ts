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
