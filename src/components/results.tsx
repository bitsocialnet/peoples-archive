// Five ways to browse the same rows. The details of the selected edition are the
// same everywhere and styled per layout.
import { memo } from 'react';
import type { ReactNode } from 'react';
import { choose } from '../actions.ts';
import type { CatalogueInfo, Message } from '../bridge.ts';
import { bytes, number, plural } from '../lib/format.ts';
import { byline, isList, isPublic, kindOf, labels, listedBy, messagesOn, savedCopy } from '../lib/library.ts';
import type { Book } from '../lib/library.ts';
import type { LayoutName } from '../lib/look.ts';
import { ROW_LIMIT, useApp } from '../store.ts';
import type { Shown } from '../store.ts';
import { Act } from './act.tsx';
import { Cover, Icon, Mark } from './graphics.tsx';

export const layoutNames: Record<LayoutName, [name: string, about: string]> = {
  covers: ['Covers and details', 'Every cover, with the chosen book beside them'],
  conversation: ['Conversation', 'What people say about each book'],
  list: ['List with filters', 'Search results you can narrow down'],
  table: ['Table', 'One line per edition, sorted by any column'],
  shelves: ['Shelves', 'One large book, then a shelf per collection'],
};

type RowProps = { book: Book; selected: boolean; copy?: Book; last?: Message };
const rowProps = (shown: Shown, book: Book): RowProps => ({
  book,
  selected: book.id === shown.selection,
  copy: savedCopy(shown.library, book.id),
  last: messagesOn(shown.messages, book).at(-1),
});

// In a private trial, a reader stands for each collection that has the book.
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
export const summary = (m: Message) => (m.text || m.title).replaceAll('https://www.gutenberg.org/ebooks/', 'Gutenberg #');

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
      {book.year || null}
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

function RowAction({ book, copy }: { book: Book; copy?: Book }) {
  // A copy without plain text opens from its own page, which has a button for each file.
  const canRead = isPublic(book) && book.formats.includes('text');
  const [on, label] = !copy
    ? canRead
      ? (['read', 'Read'] as const)
      : (['get', 'Download'] as const)
    : isPublic(copy) && !copy.files?.text
      ? (['open', 'Open'] as const)
      : (['read', 'Read'] as const);
  return (
    <Act className='secondary' on={on} value={book.id} aria-label={[`${label} ${book.title}`, book.year].filter(Boolean).join(', ')}>
      {label}
    </Act>
  );
}
const Result = memo(({ book, selected, copy, last }: RowProps) => (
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
    <RowAction book={book} copy={copy} />
  </article>
));
Result.displayName = 'Result';

const Line = memo(({ book, selected, copy, messages }: RowProps & { messages: number }) => (
  <tr data-row={book.id}>
    <td>
      <Act className='book' on='select' value={book.id} aria-pressed={selected}>
        {book.title}
      </Act>
    </td>
    <td>{book.author}</td>
    <td>{book.year || null}</td>
    <td>{book.bytes ? bytes(book.bytes) : '–'}</td>
    <td>
      {!isPublic(book) && <People count={book.sources.length} />}
      <span className='names'>{book.sources.map((s) => s.name).join(', ')}</span>
    </td>
    <td>{messages || '–'}</td>
    <td>{copy ? <Kept /> : '–'}</td>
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
    { label: 'Collection' },
    { key: 'talk', label: 'Messages' },
    { label: mac ? 'On this Mac' : 'Saved' },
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
          <Line key={book.id} {...rowProps(shown, book)} messages={messagesOn(shown.messages, book).length} />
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
function Shelves({ shown, mac }: { shown: Shown; mac: boolean }) {
  const { books, library, messages } = shown;
  return (
    <>
      <Shelf name={mac ? 'On this Mac' : 'Saved'} note='Ready to read offline.' shown={shown} books={books.filter((b) => savedCopy(library, b.id))} />
      <Shelf name='People are talking about' note='Books with messages from readers.' shown={shown} books={books.filter((b) => messagesOn(messages, b).length)} />
      {library.indexes.map((i) => (
        <Shelf
          key={i.key}
          name={i.name}
          note={isList(i) ? i.about : `${labels[i.status]}, ${plural(i.available, 'edition')}.`}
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
  if (layout === 'list') return books.map((book) => <Result key={book.id} {...rowProps(shown, book)} />);
  if (layout === 'table') return <Table shown={shown} mac={mac} />;
  if (layout === 'shelves' && shown.route !== 'saved' && !shown.filter && !shown.query) return <Shelves shown={shown} mac={mac} />;
  return (
    <div className='tiles'>
      <Tiles shown={shown} books={books} />
    </div>
  );
}
// The web app starts with the most used books. Whoever searches should know that there are more.
const LoadAll = ({ catalogue: { count, rest = 0 } }: { catalogue: CatalogueInfo }) => (
  <Act className='secondary' on='load-rest'>
    {`Search all ${number(count)} books (${bytes(rest)})`}
  </Act>
);
function Ending({ shown: { searched, found, query, library } }: { shown: Shown }) {
  const { catalogue } = library;
  if (!searched) return null;
  if (found.total <= found.rows.length)
    return query.trim() && catalogue?.rest ? (
      <div className='ending'>
        <p>{`Not here? So far you’ve searched the ${number(catalogue.ready)} most used books.`}</p>
        <LoadAll catalogue={catalogue} />
      </div>
    ) : null;
  return (
    <p className='ending'>
      {found.rows.length >= ROW_LIMIT
        ? `These are the first ${number(found.rows.length)} of ${plural(found.total, 'book')}. Search or filter to see others.`
        : 'Loading more…'}
    </p>
  );
}

// The private trial, while it starts.
export const steps: Partial<Record<string, string>> = {
  directory: 'Starting the Bitsocial community',
  publish: 'Sharing the first collection',
  acquire: 'Saving a copy with BitTorrent',
  index: 'Sharing two more collections',
  retire: 'Taking the original offline',
  reader: 'Connecting a fresh reader',
};
function Starting({ trial }: { trial: string }) {
  const now = Object.keys(steps).indexOf(trial);
  return (
    <div className='blank welcome'>
      <Mark name='logo' />
      <h2>{steps[trial]}</h2>
      <p>Everything runs on this Mac.</p>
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

type BlankProps = { title: string; icon?: 'book' | 'search' | 'mac' | 'layers'; children: ReactNode; action?: ReactNode };
const Blank = ({ title, icon = 'book', children, action }: BlankProps) => (
  <div className='blank'>
    <Icon name={icon} />
    <h3>{title}</h3>
    <p>{children}</p>
    {action}
  </div>
);
function Empty({ shown, mac }: { shown: Shown; mac: boolean }) {
  const { library, searched, found, query, choices, route, filter } = shown;
  const { catalogue } = library;
  if (searched && (!catalogue?.ready || !found.key)) return <Blank title='Opening the library'>The first books appear in a moment.</Blank>;
  if (searched && found.failed) return <Blank title='Search stopped'>{mac ? 'Quit the app and open it again.' : 'Reload the page to try again.'}</Blank>;
  if (query || Object.values(choices).some(Boolean)) {
    const rest = searched && catalogue?.rest ? catalogue : undefined;
    return (
      <Blank
        title='No matches'
        icon='search'
        action={
          <>
            {rest && <LoadAll catalogue={rest} />}
            {query && filter && (
              <Act className='secondary' on='search-all'>
                Search all your books
              </Act>
            )}
            <Act className={rest || (query && filter) ? 'link' : 'secondary'} on='clear'>
              Clear search and filters
            </Act>
          </>
        }
      >
        {rest
          ? `So far you’ve searched the ${number(rest.ready)} most used books.`
          : searched && !catalogue?.complete
            ? 'More books are still loading. This page fills in as they arrive.'
            : catalogue
              ? 'Try fewer words, or only a title or an author.'
              : 'Try fewer words, a year or a Gutenberg number.'}
      </Blank>
    );
  }
  if (!mac && route !== 'saved')
    return (
      <Blank
        title='No books here yet'
        icon='layers'
        action={
          <Act className='secondary' on='route' value='collections'>
            See your collections
          </Act>
        }
      >
        {library.lists.some((l) => l.on)
          ? 'Your collections couldn’t be loaded. Check your connection, then reload the page.'
          : 'Turn on a collection, or add one, to have books to search.'}
      </Blank>
    );
  if (route === 'saved')
    return (
      <Blank
        title='Your books live here'
        icon={mac ? 'mac' : 'book'}
        action={
          <Act className='secondary' on='browse'>
            {mac ? 'Browse editions' : 'Browse books'}
          </Act>
        }
      >
        {mac ? 'Download an edition to read it offline.' : 'Download a book to read it here. It stays in this browser.'}
      </Blank>
    );
  if (library.status === 'syncing')
    return (
      <Blank title='Looking for collections' icon='layers'>
        This can take a minute.
      </Blank>
    );
  if (!library.connected && library.trial === 'idle')
    return (
      <div className='blank welcome'>
        <Mark name='logo' />
        <h2>A library kept by its readers</h2>
        <p>Add a collection to have books to search. Or see how one survives: three start on this Mac, and the first goes offline.</p>
        <Act className='primary' on='add-collection'>
          Add a collection
        </Act>
        <Act className='secondary' on='trial'>
          Start private trial
        </Act>
      </div>
    );
  return library.connected ? (
    <Blank
      title='No collections here'
      icon='layers'
      action={
        <Act className='secondary' on='refresh'>
          Look again
        </Act>
      }
    >
      Nobody has shared one in this community yet, or they are offline.
    </Blank>
  ) : (
    <Blank
      title='No books here yet'
      icon='layers'
      action={
        <Act className='secondary' on='add-collection'>
          Add a collection
        </Act>
      }
    >
      Add a collection to have books to search.
    </Blank>
  );
}

export function Results({ shown }: { shown: Shown }) {
  const mac = useApp((s) => s.mac);
  const { library, books } = shown;
  if (steps[library.trial]) return <Starting trial={library.trial} />;
  if (!books.length) return <Empty shown={shown} mac={mac} />;
  return (
    <>
      <Layout shown={shown} mac={mac} />
      <Ending shown={shown} />
    </>
  );
}
