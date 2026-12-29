// The first page: what this is, a search, and a few ways into the collections.
import { useEffect } from 'react';
import { go, search } from '../actions.ts';
import { kinds } from '../../catalogue/format.ts';
import { number, plural } from '../lib/format.ts';
import { count, kindNames } from '../lib/kinds.ts';
import { byline, heldBy, holdsAll, isPublic, kindAs, offeredBy, periodNames, publicRow, savedCopy } from '../lib/library.ts';
import type { Book, Library, PublicRow } from '../lib/library.ts';
import { classics as wellKnown } from '../lib/shelf.ts';
import { bridge, commit, useApp, useSeen } from '../store.ts';
import type { Shown } from '../store.ts';
import { Act } from './act.tsx';
import { Cover, Icon, Wordmark } from './graphics.tsx';
import { Banner, Ways } from './keep.tsx';
import { People, Tile } from './results.tsx';

const CARDS = 8;

const Card = ({ book }: { book: Book }) => (
  <Act className='card' data-kind={kindAs(book)} data-seen={useSeen(book.id)} on='visit' value={book.id}>
    <Cover book={book} />
    <span>
      <strong>{book.title}</strong>
      <span>{byline(book)}</span>
      {!isPublic(book) && <People count={book.sources.length} />}
    </span>
  </Act>
);
function Cards({ title, books }: { title: string; books: Book[] }) {
  if (!books.length) return null;
  return (
    <section>
      <h2>{title}</h2>
      <div className='cards'>
        {books.map((book) => (
          <Card key={book.id} book={book} />
        ))}
      </div>
    </section>
  );
}

// A page for each kind of file, whether or not the reader has any yet.
function Kinds({ library }: { library?: Library }) {
  const held = library && offeredBy(library);
  return (
    <section>
      <h2>What are you looking for?</h2>
      <div className='kind-links'>
        {kinds.map((kind, i) => (
          <Act key={kind} className='kind-link' on='tab' value={kind}>
            <strong>{kindNames[kind].tab}</strong> <span>{`(${held?.[i] ? count(held[i], kind) : 'none yet'})`}</span>
          </Act>
        ))}
      </div>
    </section>
  );
}
// A few files of the kinds other than books, each in its own shape, with one book next to them.
const EACH = 2;
function useOthers(library: Library | undefined): PublicRow[] {
  const others = useApp((s) => s.others);
  const { lists = [] } = library ?? {};
  const held = library ? heldBy(library) : [];
  const present = kinds.filter((kind, i) => kind !== 'book' && held[i]);
  const asked = present.map((kind) => kind + held[kinds.indexOf(kind)]).join(' ');
  useEffect(() => {
    if (!asked) return undefined;
    let ended = false;
    const first = async (kind: (typeof kinds)[number]) => {
      const found = await bridge.search({ text: '', language: '', period: '', author: '', format: '', list: '', kind, order: 'used', offset: 0 });
      return found ? found.rows.slice(0, EACH) : [];
    };
    void Promise.all(present.map(first))
      .then((rows) => {
        // One of each first, so that a narrow window shows every kind.
        const inTurn = Array.from({ length: EACH }, (_, n) => rows.flatMap((some) => some[n] ?? [])).flat();
        if (!ended) commit({ others: inTurn.map((book) => publicRow(book, lists)) });
      })
      .catch(() => {});
    return () => {
      ended = true;
    };
    // The lists arrive as new objects with every change. Only other files ask again.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [asked]);
  // The last ones stay until new ones arrive, unless their collection is gone or turned off.
  return asked ? others.filter((b) => b.sources.some(({ key }) => lists.some((l) => l.on && l.key === key))) : [];
}
function Mixed({ library, books }: { library: Library; books: Book[] }) {
  return (
    <section>
      <h2>From your sources</h2>
      <div className='tiles' data-kind='mixed'>
        {books.map((book) => (
          <Tile key={book.id} book={book} selected={false} copy={savedCopy(library, book.id)} mixed on='visit' />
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
    { label: 'In one source', books: listed(1, 1).length },
    { label: 'In 2 to 4', books: listed(2, 4).length },
    { label: 'In 5 or more', books: listed(5, Infinity).length },
  ];
  return (
    <>
      <Bar title='How safe is the archive?' parts={parts.filter(({ books }) => books)} />
      <Cards title='Only in one source' books={listed(1, 1).slice(0, 4)} />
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
          ? ` in ${plural(on.length, 'source')}`
          : '';
    return (
      <p className='hint'>
        {`${count(catalogue.count, holdsAll(library))}${what}. `}
        <Act className='link' on='add-collection'>
          Add more
        </Act>
      </p>
    );
  }
  if (rows.length) return <p className='hint'>{`${plural(rows.length, 'edition')} in ${plural(indexes.length, 'source')}.`}</p>;
  return (
    <p className='hint'>
      {lists.some((l) => l.on) ? 'Nothing could be loaded. Check your connection, then try again.' : 'You have no source turned on. '}
      {!lists.some((l) => l.on) && (
        <Act className='link' on={lists.length ? 'route' : 'add-collection'} {...(lists.length > 0 && { value: 'sources' })}>
          {lists.length ? 'Turn one on' : 'Add a source'}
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
  const others = useOthers(library);
  const [first] = classics;
  const hasBooks = !!library && heldBy(library)[0] > 0;
  return (
    <div className='home'>
      <Banner />
      <section className='hero'>
        <Wordmark />
        <h1>An archive kept by the people who use it.</h1>
        <p>Books, research, music, film, images and software. No company runs it. Find something, open it, and pass it on.</p>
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
                aria-label='Search all files'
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
        <p className='home-links'>
          <Act className='link' on='route' value='about'>
            About People’s Archive
          </Act>
          <Act className='link' on='route' value='faq'>
            FAQ
          </Act>
          <Act className='link' on='route' value='forum'>
            Open the Forum
          </Act>
        </p>
      </section>
      {library && (
        <div className='ways'>
          {!isEmpty && <Kinds library={library} />}
          {others.length > 0 && <Mixed library={library} books={[...(first ? [first] : []), ...others]} />}
          <Cards title={mac ? 'On this Mac' : 'Saved in this browser'} books={saved.slice(0, 4)} />
          <Cards title='What people talk about' books={library.talked.slice(0, 4)} />
          <Safety library={library} />
          {shown.searched && hasBooks && (
            <>
              {classics.length > 3 ? <Cards title='Start with a classic' books={classics} /> : <Cards title='Most used' books={shown.found.rows.slice(0, CARDS)} />}
              <Bar title='Browse books by period' parts={periodNames.map((label, i) => ({ label, period: String(i), books: periods.get(i) }))} />
            </>
          )}
          <Ways />
        </div>
      )}
    </div>
  );
}
