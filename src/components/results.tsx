// Five ways to browse the same rows. The details of the selected edition are the
// same everywhere and styled per layout.
import { memo } from 'react';
import type { ReactNode } from 'react';
import { choose } from '../actions.ts';
import type { Message } from '../bridge.ts';
import { brief, bytes, number, plural, short } from '../lib/format.ts';
import { BUILT_IN, byline, isPublic, kindOf, labels, listedBy, messagesOn, savedCopy } from '../lib/library.ts';
import type { Book, Indexer } from '../lib/library.ts';
import type { LayoutName } from '../lib/look.ts';
import { ROW_LIMIT, useApp } from '../store.ts';
import type { Shown } from '../store.ts';
import { Act } from './act.tsx';
import { Cover, Dot, Icon, Mark } from './graphics.tsx';

export const layoutNames: Record<LayoutName, [name: string, about: string]> = {
  covers: ['Covers and details', 'Every cover, with the chosen book beside them'],
  conversation: ['Conversation', 'What people say about each book'],
  list: ['List with filters', 'Search results you can narrow down'],
  table: ['Table', 'One line per edition, sorted by any column'],
  shelves: ['Shelves', 'One large book, then a shelf per indexer'],
};

type RowProps = { book: Book; selected: boolean; copy?: Book; last?: Message };
const rowProps = (shown: Shown, book: Book): RowProps => ({
  book,
  selected: book.id === shown.selection,
  copy: savedCopy(shown.library, book.id),
  last: messagesOn(shown.messages, book).at(-1),
});

// A person stands for an indexer that lists the book. The built-in list is not one.
export const People = ({ count }: { count: number }) => (
  <span className='people'>
    {Array.from({ length: Math.min(count, 5) }, (_, i) => (
      <Mark key={i} />
    ))}
    {count > 5 && <small>{'+' + (count - 5)}</small>}
  </span>
);
const Kept = () => (
  <span className='kept'>
    <Icon name='check' />
    Saved
  </span>
);
export const writer = (m: Message): string => m.alias || 'Reader';
const summary = (m: Message) => (m.text || m.title).replaceAll('https://www.gutenberg.org/ebooks/', 'Gutenberg #');

const Tile = memo(({ book, selected, copy }: RowProps) => (
  <Act
    className='tile book'
    on='select'
    value={book.id}
    aria-pressed={selected}
    aria-label={[book.title, book.author, book.year, listedBy(book), copy && 'Saved'].filter(Boolean).join(', ')}
  >
    <Cover book={book} />
    <strong>{book.title}</strong>
    <span>{book.author}</span>
    <small>
      {book.year}
      {!isPublic(book) && <People count={book.sources.length} />}
      {copy && <Kept />}
    </small>
  </Act>
));
Tile.displayName = 'Tile';

const Topic = memo(({ book, selected, copy, last, connected }: RowProps & { connected: boolean }) => (
  <Act className='topic book' on='select' value={book.id} aria-pressed={selected}>
    <Cover book={book} />
    <span>
      <strong>{book.title}</strong>
      <span>{byline(book)}</span>
      <small>{last ? `${writer(last)}: ${summary(last)}` : isPublic(book) ? kindOf(book, bytes) : connected ? 'No messages yet' : listedBy(book)}</small>
    </span>
    {copy && <Kept />}
  </Act>
));
Topic.displayName = 'Topic';

function RowAction({ book, copy, mac }: { book: Book; copy?: Book; mac: boolean }) {
  const [on, label] = !mac
    ? (['open', 'Details'] as const)
    : !copy
      ? (['get', 'Download'] as const)
      : isPublic(copy) && !copy.files?.text
        ? (['open-pdf', 'Open PDF'] as const)
        : (['read', 'Read'] as const);
  return (
    <Act className='secondary' on={on} value={book.id} aria-label={`${label} ${book.title}, ${book.year}`}>
      {label}
    </Act>
  );
}
const Result = memo(({ book, selected, copy, last, mac }: RowProps & { mac: boolean }) => (
  <article className='result'>
    <span className='jacket'>
      <Cover book={book} />
    </span>
    <div>
      <small>{kindOf(book, bytes)}</small>
      <Act className='book' on='open' value={book.id} aria-pressed={selected}>
        {book.title}
      </Act>
      <p>{byline(book)}</p>
      {last && (
        <p className='quote'>
          <Icon name='talk' />
          <span>{`${writer(last)}: ${summary(last)}`}</span>
        </p>
      )}
    </div>
    <div className='holders'>
      {!isPublic(book) && (
        <>
          <People count={book.sources.length} />
          <small>{listedBy(book)}</small>
        </>
      )}
    </div>
    <RowAction book={book} copy={copy} mac={mac} />
  </article>
));
Result.displayName = 'Result';

const Line = memo(({ book, selected, copy, messages, mac }: RowProps & { messages: number; mac: boolean }) => (
  <tr data-row={book.id}>
    <td>
      <Act className='book' on='select' value={book.id} aria-pressed={selected}>
        {book.title}
      </Act>
    </td>
    <td>{book.author}</td>
    <td>{book.year}</td>
    <td>{book.bytes ? bytes(book.bytes) : '–'}</td>
    <td>
      {!isPublic(book) && <People count={book.sources.length} />}
      <span className='names'>{book.sources.map((s) => s.name).join(', ')}</span>
    </td>
    <td>{messages || '–'}</td>
    {mac && <td>{copy ? <Kept /> : '–'}</td>}
  </tr>
));
Line.displayName = 'Line';

function Table({ shown, mac }: { shown: Shown; mac: boolean }) {
  const { sort, books } = shown;
  const years = sort === 'old' || sort === 'new';
  const columns = [
    { key: 'title', label: 'Title' },
    { key: 'author', label: 'Author' },
    { key: sort === 'old' ? 'new' : 'old', label: 'Year', chosen: years },
    { key: 'size', label: 'Size' },
    { label: 'Listed by' },
    { key: 'talk', label: 'Messages' },
    ...(mac ? [{ label: 'On this Mac' }] : []),
  ];
  const direction = sort === 'new' || sort === 'talk' ? 'descending' : 'ascending';
  return (
    <table>
      <thead>
        <tr>
          {columns.map(({ key, label, chosen = key === sort }) => (
            <th key={label} scope='col' aria-sort={chosen ? direction : undefined}>
              {key ? (
                <Act on='sort' value={key}>
                  {label}
                </Act>
              ) : (
                label
              )}
            </th>
          ))}
        </tr>
      </thead>
      {/* The whole line chooses its book. The title is the button that keyboards reach. */}
      <tbody
        onClick={({ target }) => {
          const row = target instanceof Element && !target.closest('button') && target.closest<HTMLElement>('[data-row]');
          if (row && row.dataset.row) choose(row.dataset.row);
        }}
      >
        {books.map((book) => (
          <Line key={book.id} {...rowProps(shown, book)} messages={messagesOn(shown.messages, book).length} mac={mac} />
        ))}
      </tbody>
    </table>
  );
}

const Tiles = ({ shown, books }: { shown: Shown; books: Book[] }) => books.map((book) => <Tile key={book.id} {...rowProps(shown, book)} />);
function Shelf({ name, note, shown, books }: { name: string; note: string; shown: Shown; books: Book[] }) {
  if (!books.length) return null;
  return (
    <section className='shelf'>
      <h2>{name}</h2>
      <p>{note}</p>
      <div>
        <Tiles shown={shown} books={books} />
      </div>
    </section>
  );
}
function Shelves({ shown }: { shown: Shown }) {
  const { books, library, messages } = shown;
  return (
    <>
      <Shelf name='On this Mac' note='Ready to read offline.' shown={shown} books={books.filter((b) => savedCopy(library, b.id))} />
      <Shelf name='People are talking about' note='Editions with messages on Bitsocial.' shown={shown} books={books.filter((b) => messagesOn(messages, b).length)} />
      {library.indexes.map((i) => (
        <Shelf
          key={i.key}
          name={i.name}
          note={i.key === BUILT_IN ? 'Most used first.' : `${labels[i.status]}, ${plural(i.available, 'edition')}.`}
          shown={shown}
          books={books.filter((b) => b.sources.some((s) => s.key === i.key))}
        />
      ))}
    </>
  );
}

function Layout({ shown, mac }: { shown: Shown; mac: boolean }) {
  const { books, layout, library } = shown;
  if (layout === 'conversation') return books.map((book) => <Topic key={book.id} {...rowProps(shown, book)} connected={library.connected} />);
  if (layout === 'list') return books.map((book) => <Result key={book.id} {...rowProps(shown, book)} mac={mac} />);
  if (layout === 'table') return <Table shown={shown} mac={mac} />;
  if (layout === 'shelves' && shown.route !== 'saved' && !shown.filter && !shown.query) return <Shelves shown={shown} />;
  return (
    <div className='tiles'>
      <Tiles shown={shown} books={books} />
    </div>
  );
}
function Ending({ shown: { searched, found } }: { shown: Shown }) {
  if (!searched || found.total <= found.rows.length) return null;
  return (
    <p className='ending'>
      {found.rows.length >= ROW_LIMIT
        ? `These are the first ${number(found.rows.length)} of ${plural(found.total, 'book')}. Search or filter to see others.`
        : 'Loading more…'}
    </p>
  );
}

const Publisher = ({ indexer: i, selected }: { indexer: Indexer; selected: boolean }) => (
  <Act className={i.available ? 'entry' : 'entry away'} on='select' value={i.key} aria-pressed={selected}>
    <Mark />
    <span>
      <strong>{i.name}</strong>
      <small>
        <Dot status={i.status} />
        {labels[i.status]}
      </small>
      <code>{i.key === BUILT_IN ? i.key : short(i.key)}</code>
    </span>
    <span className='tag'>{plural(i.available, i.key === BUILT_IN ? 'book' : 'edition')}</span>
  </Act>
);

// The private trial, while it starts.
export const steps: Partial<Record<string, string>> = {
  directory: 'Starting the Bitsocial community',
  publish: 'Publishing the original catalogue',
  acquire: 'Preserving a copy over BitTorrent',
  index: 'Publishing independent catalogues',
  retire: 'Taking the original offline',
  reader: 'Connecting a fresh reader',
};
function Starting({ trial }: { trial: string }) {
  const now = Object.keys(steps).indexOf(trial);
  return (
    <div className='blank welcome'>
      <Mark name='logo' />
      <h2>{steps[trial]}</h2>
      <p>Temporary peers run only on this Mac.</p>
      <ol>
        {Object.entries(steps).map(([step, label], i) => (
          <li key={step} className={i === now ? 'now' : i < now ? 'done' : ''}>
            <Icon name='check' />
            {label}
          </li>
        ))}
      </ol>
    </div>
  );
}

type BlankProps = { title: string; icon?: 'book' | 'search' | 'mac' | 'nodes'; children: ReactNode; action?: ReactNode };
const Blank = ({ title, icon = 'book', children, action }: BlankProps) => (
  <div className='blank'>
    <Icon name={icon} />
    <h3>{title}</h3>
    <p>{children}</p>
    {action}
  </div>
);
function Empty({ shown, mac }: { shown: Shown; mac: boolean }) {
  const { library, searched, found, query, choices, route } = shown;
  const { catalogue } = library;
  if (searched && (!catalogue?.ready || !found.key)) return <Blank title='Opening the library'>The first books appear in a moment.</Blank>;
  if (searched && found.failed) return <Blank title='Search stopped'>{mac ? 'Quit the app and open it again.' : 'Reload the page to try again.'}</Blank>;
  if (query || Object.values(choices).some(Boolean))
    return (
      <Blank
        title='No matches'
        icon='search'
        action={
          <Act className='secondary' on='clear'>
            Clear search and filters
          </Act>
        }
      >
        {searched && catalogue?.rest
          ? `Only the ${brief(catalogue.ready)} most used books are loaded. Load all of them below to search the rest.`
          : searched && !catalogue?.complete
            ? 'The catalogue is still loading. More books become searchable every second.'
            : catalogue
              ? 'Try fewer words, or only a title or an author.'
              : 'Try fewer words, a year or a Gutenberg number.'}
      </Blank>
    );
  if (!mac) return <Blank title='No books here yet'>The catalogue couldn’t be loaded. Reload the page to try again.</Blank>;
  if (route === 'saved')
    return (
      <Blank
        title='Your books live here'
        icon='mac'
        action={
          <Act className='secondary' on='browse'>
            Browse editions
          </Act>
        }
      >
        Download an edition to read it offline.
      </Blank>
    );
  if (library.status === 'syncing')
    return (
      <Blank title='Finding catalogues' icon='nodes'>
        Checking signed announcements through Bitsocial.
      </Blank>
    );
  if (!library.connected && library.trial === 'idle')
    return (
      <div className='blank welcome'>
        <Mark name='logo' />
        <h2>A library kept by its readers</h2>
        <p>Start three indexers on this Mac. The original goes offline before you search. Find a surviving copy and download it with BitTorrent.</p>
        <Act className='primary' on='trial'>
          Start private trial <Icon name='right' />
        </Act>
        <Act className='link' on='connect'>
          Use my own Bitsocial node
        </Act>
      </div>
    );
  return library.connected ? (
    <Blank
      title='No catalogues available'
      icon='nodes'
      action={
        <Act className='secondary' on='refresh'>
          Refresh catalogues
        </Act>
      }
    >
      Try another directory or refresh in a moment.
    </Blank>
  ) : (
    <Blank
      title='Find a library'
      icon='nodes'
      action={
        <Act className='secondary' on='connect'>
          Connect to Bitsocial
        </Act>
      }
    >
      Connect your local Bitsocial node to a directory of independent indexers.
    </Blank>
  );
}

export function Results({ shown }: { shown: Shown }) {
  const mac = useApp((s) => s.mac);
  const { library, route, indexers, books, selection } = shown;
  if (steps[library.trial]) return <Starting trial={library.trial} />;
  if (route === 'indexes' && indexers.length) return indexers.map((i) => <Publisher key={i.key} indexer={i} selected={i.key === selection} />);
  if (!books.length) return <Empty shown={shown} mac={mac} />;
  return (
    <>
      <Layout shown={shown} mac={mac} />
      <Ending shown={shown} />
    </>
  );
}
