// The first page: what this is, a search, and a few ways into the books.
import { useEffect } from 'react';
import { go, search } from '../actions.ts';
import { number, plural } from '../lib/format.ts';
import { byline, isPublic, periodNames, publicRow } from '../lib/library.ts';
import type { Book, Library } from '../lib/library.ts';
import { classics as wellKnown } from '../lib/shelf.ts';
import { bridge, commit, useApp } from '../store.ts';
import type { Shown } from '../store.ts';
import { Act } from './act.tsx';
import { Cover, Icon, Mark } from './graphics.tsx';
import { Banner, Ways } from './keep.tsx';
import { People } from './results.tsx';

const CARDS = 8;

function Cards({ title, books }: { title: string; books: Book[] }) {
  if (!books.length) return null;
  return (
    <section>
      <h2>{title}</h2>
      <div className='cards'>
        {books.map((book) => (
          <Act key={book.id} className='card' on='visit' value={book.id}>
            <Cover book={book} />
            <span>
              <strong>{book.title}</strong>
              <span>{byline(book)}</span>
              {!isPublic(book) && <People count={book.sources.length} />}
            </span>
          </Act>
        ))}
      </div>
    </section>
  );
}

// One bar, split by how many books each part holds.
type Part = { label: string; books?: number; period?: string };
function Bar({ title, parts }: { title: string; parts: Part[] }) {
  return (
    <section>
      <h2>{title}</h2>
      <div className='split'>
        {parts.map(({ label, books, period }, i) => {
          const inside = (
            <>
              <b>{books === undefined ? '–' : number(books)}</b>
              <span>{label}</span>
            </>
          );
          const props = { className: 'share share-' + (parts.length - i), style: { flexGrow: books ?? 1 } };
          return period === undefined ? (
            <div key={label} {...props}>
              {inside}
            </div>
          ) : (
            <Act key={label} on='period' value={period} {...props}>
              {inside}
            </Act>
          );
        })}
      </div>
    </section>
  );
}

// How many collections have each edition. An edition in one is lost with that collection.
function Safety({ library: { rows } }: { library: Library }) {
  if (!rows.length) return null;
  const listed = (least: number, most: number) => rows.filter(({ sources }) => sources.length >= least && sources.length <= most);
  const parts = [
    { label: 'In one collection', books: listed(1, 1).length },
    { label: 'In 2 to 4', books: listed(2, 4).length },
    { label: 'In 5 or more', books: listed(5, Infinity).length },
  ];
  return (
    <>
      <Bar title='How safe is the library?' parts={parts.filter(({ books }) => books)} />
      <Cards title='Only in one collection' books={listed(1, 1).slice(0, 4)} />
    </>
  );
}

function Size({ library }: { library: Library }) {
  const { catalogue, lists, rows, indexes } = library;
  const on = lists.filter((l) => l.on && l.ready);
  if (catalogue?.count && !catalogue.failed) {
    const [{ rights } = { rights: null }] = on;
    const what =
      on.length === 1 && rights
        ? ` published up to ${rights.publishedUpTo}, out of copyright in the United States`
        : on.length > 1
          ? ` in ${plural(on.length, 'collection')}`
          : '';
    return (
      <p className='hint'>
        {`${plural(catalogue.count, 'book')}${what}. `}
        <Act className='link' on='add-collection'>
          Add more
        </Act>
      </p>
    );
  }
  if (rows.length) return <p className='hint'>{`${plural(rows.length, 'edition')} in ${plural(indexes.length, 'collection')}.`}</p>;
  return (
    <p className='hint'>
      {lists.some((l) => l.on) ? 'No books could be loaded. Check your connection, then try again.' : 'You have no collection turned on. '}
      {!lists.some((l) => l.on) && (
        <Act className='link' on={lists.length ? 'route' : 'add-collection'} {...(lists.length > 0 && { value: 'collections' })}>
          {lists.length ? 'Turn one on' : 'Add a collection'}
        </Act>
      )}
    </p>
  );
}
function Start() {
  return (
    <p className='start'>
      <Act className='primary' on='trial'>
        Start private trial <Icon name='right' />
      </Act>
      <Act className='link' on='connect'>
        Use my own Bitsocial node
      </Act>
    </p>
  );
}

// The well-known books that are in the reader's collections. They are asked for again when those change.
function useClassics(library: Library | undefined): Book[] {
  const classics = useApp((s) => s.classics);
  const { lists = [], catalogue } = library ?? {};
  // They are all near the start of their collection.
  const loaded = lists.filter((l) => l.on && l.ready).map((l) => [l.key, Math.min(l.ready, 20_000)].join(' '));
  const asked = catalogue && !catalogue.failed ? loaded.join('\n') : '';
  useEffect(() => {
    if (!asked) return undefined;
    let ended = false;
    void bridge
      .find(wellKnown)
      .then((found) => {
        if (!ended) commit({ classics: found.map((book) => publicRow(book, lists)) });
      })
      .catch(() => {});
    return () => {
      ended = true;
    };
    // The lists arrive as new objects with every change. Only another set of books asks again.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [asked]);
  return asked ? classics : [];
}

// The web app shows the top of the page before its catalogue has opened.
export function Home({ shown }: { shown: Shown | null }) {
  const mac = useApp((s) => s.mac);
  const library = shown?.library;
  const { catalogue, rows = [], saved = [] } = library ?? {};
  const isEmpty = mac && !catalogue && !rows.length;
  const periods = new Map(shown?.found.groups?.period);
  const classics = useClassics(library);
  return (
    <div className='home'>
      <Banner />
      <section className='hero'>
        <Mark name='logo' />
        <div>
          <h1>A library kept by its readers.</h1>
          <p>No company runs it. Find a book, read it here or download it, and pass it on to other readers.</p>
          {isEmpty ? (
            <Start />
          ) : (
            <form
              role='search'
              onSubmit={(event) => {
                event.preventDefault();
                const query = String(new FormData(event.currentTarget).get('query') ?? '');
                go('browse', { query });
                if (query) search();
              }}
            >
              <label className='search'>
                <Icon name='search' />
                <input
                  type='search'
                  id='home-query'
                  name='query'
                  aria-label='Search books'
                  autoComplete='off'
                  spellCheck={false}
                  maxLength={160}
                  placeholder='Title, author or year'
                />
              </label>
              <button type='submit' className='primary'>
                Search
              </button>
            </form>
          )}
          {library && !isEmpty && <Size library={library} />}
        </div>
      </section>
      {library && (
        <div className='ways'>
          <Cards title={mac ? 'On this Mac' : 'Saved in this browser'} books={saved.slice(0, 4)} />
          <Cards title='What readers talk about' books={library.talked.slice(0, 4)} />
          <Safety library={library} />
          {shown.searched && (
            <>
              {classics.length > 3 ? <Cards title='Start with a classic' books={classics} /> : <Cards title='Most used' books={shown.found.rows.slice(0, CARDS)} />}
              <Bar title='Browse by period' parts={periodNames.map((label, i) => ({ label, period: String(i), books: periods.get(i) }))} />
            </>
          )}
          <Ways />
        </div>
      )}
    </div>
  );
}
