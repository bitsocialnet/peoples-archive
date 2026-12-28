// The text of a book as paragraphs, without what a scan has before its title page.
type Block = { text: string; kind?: 'display' | 'indented' };

// Keep title pages, headings and indented stanzas apart from running text.
function blocksOf(body: string): Block[] {
  return body
    .split(/\r?\n[ \t]*\r?\n+/)
    .filter((block) => block.trim())
    .map((block) => {
      const text = block.trim();
      if (text.length < 250 && (/^ {9,}/.test(block) || (text === text.toUpperCase() && /\p{L}/u.test(text)))) return { text, kind: 'display' };
      if (/^(?: {3,}|\t)/m.test(block)) return { text, kind: 'indented' };
      return { text: text.replace(/\s+/g, ' ') };
    });
}
// A scan starts with library stamps, and with whatever the machine saw in stains on the cover. The title page
// comes after them. The original layout still shows everything.
const SCANNED = /digitized (?:by|for)|microsoft corp|archive\.org\/details|books\.google|astor.{1,12}tilden/i;
const LIBRARY = /\b(?:public|university|college|state|city|free)\s+librar|\blibrar(?:y|ies)\s+of\b/i;
// A stamp is a name, so most of its words are capitalized. A sentence that mentions a library is part of the book.
const isStamp = ({ text }: Block) =>
  text.length < 300 && (SCANNED.test(text) || (LIBRARY.test(text) && (text.match(/(?<!\p{L})\p{Lu}/gu)?.length ?? 0) >= (text.match(/(?<!\p{L})\p{Ll}/gu)?.length ?? 0)));
const WORD = /^[“"'([]*(?:\p{Lu}?[\p{Ll}’'-]+|[\p{Lu}’'.&-]+|\d+)[.,;:!?”"')\]]*$/u;
function wordsIn({ text }: Block): number {
  if (/\p{Lo}{3}/u.test(text)) return 2;
  const marks = text.split(/\s+/);
  const words = marks.filter((mark) => WORD.test(mark));
  return words.length > marks.length * 0.6 ? words.filter((word) => /\p{L}{3}/u.test(word)).length : 0;
}
function fromStart(blocks: Block[]): Block[] {
  const first = blocks.slice(0, 160).map(wordsIn);
  const stamp = blocks.slice(0, 60).findLastIndex(isStamp);
  // A smudge can look like two words, but not like a page of them.
  let start = first.findIndex((words, i) => i > stamp && words > 1 && first.slice(i + 1, i + 6).filter(Boolean).length > 1);
  // The line above it can be a title of one word.
  while (start - 1 > stamp && first[start - 1]) start -= 1;
  // Or, above a paragraph, the number of the chapter.
  if (start - 1 > stamp && !blocks[start].kind && /^[IVXLC]+\.?$/.test(blocks[start - 1].text)) start -= 1;
  return start > 0 ? blocks.slice(start) : blocks;
}
export function splitText(text: string) {
  const start = /^\*\*\* START OF .+$/im.exec(text);
  const offset = start ? start.index + start[0].length : 0;
  const body = text.slice(offset);
  // Very long files and files without line breaks would make the page too heavy.
  const canFlow = body.length <= 2_000_000 && body.split(/\r?\n\s*\r?\n/, 12001).length < 12001;
  return { header: text.slice(0, offset), body, canFlow, blocks: !canFlow ? [] : start ? blocksOf(body) : fromStart(blocksOf(body)) };
}
