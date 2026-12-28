// The book itself. It is only displayed: the bytes on disk are never changed,
// and nothing in a book is read as markup.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { closeReader, hideFind, search } from '../actions.ts';
import { useApp } from '../store.ts';
import type { Reading } from '../store.ts';
import { Icon } from './graphics.tsx';

type Block = { text: string; kind?: 'display' | 'indented' };
type Match = [node: Text, start: number, length: number];
const MAX_MATCHES = 2000;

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
const STAMP = /\blibrar|public lib|digitized by|digitized for|microsoft corp|archive\.org\/details|books\.google|astor.{1,12}tilden/i;
const WORD = /^[“"'([]*(?:\p{Lu}?[\p{Ll}’'-]+|[\p{Lu}’'.&-]+|\d+)[.,;:!?”"')\]]*$/u;
function wordsIn({ text }: Block): number {
  if (/\p{Lo}{3}/u.test(text)) return 2;
  const marks = text.split(/\s+/);
  const words = marks.filter((mark) => WORD.test(mark));
  return words.length > marks.length * 0.6 ? words.filter((word) => /\p{L}{3}/u.test(word)).length : 0;
}
function fromStart(blocks: Block[]): Block[] {
  const first = blocks.slice(0, 160).map(wordsIn);
  const stamp = blocks.slice(0, 60).findLastIndex(({ text }) => text.length < 300 && STAMP.test(text));
  // A smudge can look like two words, but not like a page of them.
  const start = first.findIndex((words, i) => i > stamp && words > 1 && first.slice(i + 1, i + 6).filter(Boolean).length > 1);
  return start > 0 ? blocks.slice(start) : blocks;
}
function split(text: string) {
  const start = /^\*\*\* START OF .+$/im.exec(text);
  const offset = start ? start.index + start[0].length : 0;
  const body = text.slice(offset);
  // Very long files and files without line breaks would make the page too heavy.
  const canFlow = body.length <= 2_000_000 && body.split(/\r?\n\s*\r?\n/, 12001).length < 12001;
  return { header: text.slice(0, offset), body, canFlow, blocks: canFlow ? fromStart(blocksOf(body)) : [] };
}
const position = (pages: HTMLElement) => pages.scrollTop / Math.max(1, pages.scrollHeight - pages.clientHeight);
const moveTo = (pages: HTMLElement, part: number) => pages.scrollTo(0, part * (pages.scrollHeight - pages.clientHeight));

function FindBar({ text, pages }: { text: React.RefObject<HTMLElement | null>; pages: React.RefObject<HTMLElement | null> }) {
  const matches = useRef<Match[]>([]);
  const at = useRef(-1);
  const [status, setStatus] = useState('');
  useEffect(() => () => window.getSelection()?.removeAllRanges(), []);

  const move = (step: number) => {
    const { length } = matches.current;
    if (!length || !pages.current) return;
    at.current = (at.current + step + length) % length;
    const [node, start, size] = matches.current[at.current];
    const range = new Range();
    range.setStart(node, start);
    range.setEnd(node, start + size);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    pages.current.scrollBy(0, range.getBoundingClientRect().top - pages.current.getBoundingClientRect().top - pages.current.clientHeight / 3);
    setStatus(`${at.current + 1} of ${length}${length >= MAX_MATCHES ? '+' : ''}`);
  };
  const find = (value: string) => {
    matches.current = [];
    at.current = -1;
    window.getSelection()?.removeAllRanges();
    const term = value.trim();
    setStatus(term && 'No matches');
    if (!term || !text.current) return;
    const pattern = new RegExp(term.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&'), 'giu');
    const nodes = document.createTreeWalker(text.current, NodeFilter.SHOW_TEXT);
    while (matches.current.length < MAX_MATCHES && nodes.nextNode()) {
      const node = nodes.currentNode as Text;
      for (const result of node.data.matchAll(pattern)) {
        matches.current.push([node, result.index, result[0].length]);
        if (matches.current.length >= MAX_MATCHES) break;
      }
    }
    move(1);
  };
  return (
    <div id='findbar'>
      <label className='search'>
        <span data-icon='search'>
          <Icon name='search' />
        </span>
        <input
          id='find'
          type='search'
          autoComplete='off'
          placeholder='Find in book'
          aria-label='Find in book'
          onChange={({ target }) => find(target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            move(event.shiftKey ? -1 : 1);
          }}
        />
      </label>
      <span id='matches' aria-live='polite'>
        {status}
      </span>
      <button type='button' className='icon' aria-label='Previous occurrence' onClick={() => move(-1)}>
        ↑
      </button>
      <button type='button' className='icon' aria-label='Next occurrence' onClick={() => move(1)}>
        ↓
      </button>
      <button type='button' className='icon' aria-label='Close find' onClick={hideFind}>
        <span data-icon='close'>
          <Icon name='close' />
        </span>
      </button>
    </div>
  );
}

function Pages({ reading: { book, text, digest } }: { reading: Reading }) {
  const finding = useApp((s) => s.finding);
  const { header, body, canFlow, blocks } = useMemo(() => split(text), [text]);
  const [flow, setFlow] = useState(canFlow);
  const [size, setSize] = useState(() => Number(localStorage.getItem('type-size')) || 19);
  const [read, setRead] = useState(0);
  const pages = useRef<HTMLDivElement>(null);
  const article = useRef<HTMLElement>(null);
  const start = useRef<HTMLElement>(null);
  const toStart = () => start.current?.scrollIntoView({ block: 'start' });

  // Open at the last place, and remember it on the way out.
  useLayoutEffect(() => {
    const node = pages.current;
    if (!node) return;
    const key = 'progress-' + digest;
    const progress = localStorage.getItem(key);
    if (progress === null) start.current?.scrollIntoView({ block: 'start' });
    else moveTo(node, Number(progress));
    node.focus({ preventScroll: true });
    let last = position(node);
    const follow = () => {
      last = position(node);
      setRead(Math.round(100 * last));
    };
    follow();
    node.addEventListener('scroll', follow);
    return () => {
      node.removeEventListener('scroll', follow);
      localStorage.setItem(key, String(last));
    };
  }, [digest]);

  // A change of type or layout keeps the place in the book.
  const keepPlace = (change: () => void) => {
    const node = pages.current;
    if (!node) return;
    const was = position(node);
    flushSync(change);
    moveTo(node, was);
  };
  const resize = (delta: number) => {
    const next = Math.max(14, Math.min(29, size + delta));
    localStorage.setItem('type-size', String(next));
    keepPlace(() => setSize(next));
  };

  return (
    <section id='reader'>
      <header>
        <button type='button' className='quiet' onClick={closeReader}>
          <span data-icon='back'>
            <Icon name='back' />
          </span>{' '}
          Library
        </button>
        <strong id='reader-title'>{[book.title, book.year].filter(Boolean).join(' · ')}</strong>
        <div className='reader-tools'>
          <button type='button' className='icon' aria-label='Decrease type size' onClick={() => resize(-1)}>
            A−
          </button>
          <button type='button' className='icon' aria-label='Increase type size' onClick={() => resize(1)}>
            A+
          </button>
          <button type='button' className='icon' aria-label='Find in book' onClick={search}>
            <span data-icon='search'>
              <Icon name='search' />
            </span>
          </button>
        </div>
      </header>
      {finding && <FindBar text={article} pages={pages} />}
      <div id='pages' ref={pages} tabIndex={0}>
        <article id='text' ref={article} className={flow ? 'flow' : ''} style={{ fontSize: size }}>
          <p>{header}</p>
          <section id='body-start' ref={start}>
            {flow
              ? blocks.map((block, i) => (
                  <p key={i} className={block.kind}>
                    {block.text}
                  </p>
                ))
              : body}
          </section>
        </article>
      </div>
      <footer>
        {header && (
          <>
            <button type='button' className='link' onClick={() => pages.current?.scrollTo(0, 0)}>
              File header
            </button>
            <button type='button' className='link' onClick={toStart}>
              Start of book
            </button>
          </>
        )}
        {canFlow && (
          <button
            type='button'
            id='layout'
            className='link'
            onClick={() => {
              hideFind();
              keepPlace(() => setFlow(!flow));
            }}
          >
            {flow ? 'Original layout' : 'Reading layout'}
          </button>
        )}
        <span id='progress'>{read + '%'}</span>
      </footer>
    </section>
  );
}

export function Reader() {
  const reading = useApp((s) => s.reading);
  return reading && <Pages key={reading.digest} reading={reading} />;
}
