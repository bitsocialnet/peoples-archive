// Five ways to browse the same rows. The details of the selected edition are the
// same everywhere and styled per layout.
import { memo } from 'react';
import type { ReactNode } from 'react';
import { choose } from '../actions.ts';
import type { CatalogueInfo, ListInfo, Message } from '../bridge.ts';
import { bytes, number, plural } from '../lib/format.ts';
import { count, kindNames, titled } from '../lib/kinds.ts';
import { byline, described, heldBy, holdsAll, isList, isPublic, kindAs, labels, listedBy, messagesOn, restOf, savedCopy, unread } from '../lib/library.ts';
import type { Book, Library } from '../lib/library.ts';
import type { LayoutName } from '../lib/look.ts';
import { ROW_LIMIT, useApp, useSeen } from '../store.ts';
import type { Shown } from '../store.ts';
import { kinds } from '../../catalogue/format.ts';
import type { Kind } from '../../catalogue/format.ts';
import { Act } from './act.tsx';
import { Cover, Icon, Mark } from './graphics.tsx';
import type { IconName } from './graphics.tsx';

export const layoutNames: Record<LayoutName, [name: string, about: string]> = {
  covers: ['Covers and details', 'Every cover, with the chosen one beside them'],
  conversation: ['Conversation', 'What people say about each file'],
  list: ['List with filters', 'Search results you can narrow down'],
  table: ['Table', 'One line per edition, sorted by any column'],
  shelves: ['Shelves', 'One large cover, then a shelf per collection'],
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

// `mixed` is whether files of other kinds stand next to it.
export const Tile = memo(({ book, selected, copy, mixed, on = 'select' }: RowProps & { mixed?: boolean; on?: 'select' | 'visit' }) => (
  <Act
    className='tile book'
    data-kind={kindAs(book)}
    data-seen={useSeen(book.id)}
    on={on}
    value={book.id}
    aria-pressed={selected}
    aria-label={[book.title, mixed && titled(kindAs(book)), book.author, book.year, listedBy(book), copy && 'Saved'].filter(Boolean).join(', ')}
  >
    <Cover book={book} />
    <strong>{book.title}</strong>
    <span>{book.author}</span>
    <small>
      {[mixed && titled(kindAs(book)), book.year].filter(Boolean).join(', ')}
      {!isPublic(book) && <People count={book.sources.length} />}
      {copy && <Kept />}
    </small>
  </Act>
));
Tile.displayName = 'Tile';

const Topic = memo(({ book, selected, copy, last, connected }: RowProps & { connected: boolean }) => (
  <Act className='topic book' on='select' value={book.id} aria-pressed={selected} data-seen={useSeen(book.id)}>
    <Cover book={book} />
    <span>
      <strong>{book.title}</strong>
      <span>{byline(book)}</span>
      <small>{last ? `${writer(last)}: ${summary(last)}` : isPublic(book) ? described(book, bytes) : connected ? 'No messages yet' : listedBy(book)}</small>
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
      <small>{described(book, bytes)}</small>
      <Act className='book' on='open' value={book.id} aria-pressed={selected} data-seen={useSeen(book.id)}>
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
      <Act className='book' on='select' value={book.id} aria-pressed={selected} data-seen={useSeen(book.id)}>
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
  const { sort, books, kind } = shown;
  const years = sort === 'old' || sort === 'new';
  const columns = [
    { key: 'title', label: 'Title' },
    { key: 'author', label: kindNames[kind || 'book'].by },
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

const Tiles = ({ shown, books, mixed }: { shown: Shown; books: Book[]; mixed?: boolean }) =>
  books.map((book) => <Tile key={book.id} {...rowProps(shown, book)} mixed={mixed} />);
// The first page decides, so that nothing jumps while more rows arrive.
function kindIn(books: readonly Book[]): Kind | 'mixed' {
  const [first, ...others] = new Set(books.slice(0, 60).map(kindAs));
  return others.length ? 'mixed' : first;
}
function Shelf({ name, note, shown, books }: { name: string; note: string; shown: Shown; books: Book[] }) {
  if (!books.length) return null;
  return (
    <section className='shelf'>
      <h2>{name}</h2>
      <p>{note}</p>
      <div>
        <Tiles shown={shown} books={books} mixed={kindIn(books) === 'mixed'} />
      </div>
    </section>
  );
}
function Shelves({ shown, mac }: { shown: Shown; mac: boolean }) {
  const { books, library, messages } = shown;
  return (
    <>
      <Shelf name={mac ? 'On this Mac' : 'Saved'} note='Ready without a connection.' shown={shown} books={books.filter((b) => savedCopy(library, b.id))} />
      <Shelf
        name='People are talking about'
        note='Files with messages from the communities you follow.'
        shown={shown}
        books={books.filter((b) => messagesOn(messages, b).length)}
      />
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
  const kind = kindIn(books);
  return (
    <div className='tiles' data-kind={kind}>
      <Tiles shown={shown} books={books} mixed={kind === 'mixed'} />
    </div>
  );
}
// The web app starts with the most used files. Whoever searches should know that there are more.
const LoadAll = ({ catalogue, only }: { catalogue: CatalogueInfo; only: Kind | '' }) => (
  <Act className='secondary' on='load-rest'>
    {`Search all ${count(catalogue.count, only)} (${bytes(catalogue.rest ?? 0)})`}
  </Act>
);
const loadedSoFar = ({ ready }: CatalogueInfo, only: Kind | '') => `So far you’ve searched the ${number(ready)} most used ${only ? kindNames[only].many : 'files'}.`;
function Ending({ shown: { searched, found, query, library, kind } }: { shown: Shown }) {
  const catalogue = restOf(library, kind) ? library.catalogue : null;
  const only = holdsAll(library);
  if (!searched) return null;
  if (found.total <= found.rows.length)
    return query.trim() && catalogue ? (
      <div className='ending'>
        <p>{'Not here? ' + loadedSoFar(catalogue, only)}</p>
        <LoadAll catalogue={catalogue} only={only} />
      </div>
    ) : null;
  return (
    <p className='ending'>
      {found.rows.length >= ROW_LIMIT
        ? `These are the first ${number(found.rows.length)} of ${count(found.total, kind || only)}. Search or filter to see others.`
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

type BlankProps = { title: string; icon?: IconName; children: ReactNode; action?: ReactNode };
const Blank = ({ title, icon = 'book', children, action }: BlankProps) => (
  <div className='blank'>
    <Icon name={icon} />
    <h3>{title}</h3>
    <p>{children}</p>
    {action}
  </div>
);
// A page of a kind that no collection has yet. Some lists that come with the app wait to be added.
function NoneYet({ kind, library }: { kind: Kind; library: Library }) {
  const { page, many } = kindNames[kind];
  const offered = library.suggestions.filter((s) => s.mixed);
  return (
    <Blank
      title={`No ${many} yet`}
      icon={page}
      action={
        <>
          {offered.map(({ key, name, count: n }) => (
            <Act key={key} className='primary' on='add-list' value={key}>
              {`Add “${name}” (${count(n, '')})`}
            </Act>
          ))}
          <Act className={offered.length ? 'link' : 'secondary'} on='add-collection'>
            Add another collection
          </Act>
        </>
      }
    >
      {`None of your collections has any ${many}. Add one that does, or make your own from a folder, a torrent or a link.`}
    </Blank>
  );
}
// The same page while some files have not loaded, so that nobody can say yet.
function NoneSoFar({ kind, library, lists }: { kind: Kind; library: Library; lists: ListInfo[] }) {
  const { page, many } = kindNames[kind];
  const rest = restOf(library, kind) ? library.catalogue : null;
  const isLoading = lists.some((l) => l.status === 'loading' || l.status === 'checking');
  return (
    <Blank
      title={`No ${many} so far`}
      icon={page}
      action={
        rest ? (
          <LoadAll catalogue={rest} only={holdsAll(library)} />
        ) : (
          !isLoading && (
            <Act className='secondary' on='route' value='collections'>
              See your collections
            </Act>
          )
        )
      }
    >
      {rest
        ? loadedSoFar(rest, holdsAll(library))
        : isLoading
          ? 'More files are still loading. This page fills in as they arrive.'
          : 'Some of your files couldn’t be loaded, so there may be others.'}
    </Blank>
  );
}
function Empty({ shown, mac }: { shown: Shown; mac: boolean }) {
  const { library, searched, found, query, choices, route, filter, kind } = shown;
  const { catalogue } = library;
  const only = holdsAll(library);
  if (searched && (!catalogue?.ready || !found.key)) return <Blank title='Opening your collections'>The first files appear in a moment.</Blank>;
  if (searched && found.failed) return <Blank title='Search stopped'>{mac ? 'Quit the app and open it again.' : 'Reload the page to try again.'}</Blank>;
  if (query || Object.values(choices).some(Boolean)) {
    const rest = searched && restOf(library, kind) && catalogue ? catalogue : undefined;
    return (
      <Blank
        title='No matches'
        icon='search'
        action={
          <>
            {rest && <LoadAll catalogue={rest} only={only} />}
            {query && (filter || kind) && route !== 'saved' && (
              <Act className='secondary' on='search-all'>
                {kind && !filter ? 'Search every kind of file' : 'Search all your collections'}
              </Act>
            )}
            <Act className={rest || (query && (filter || kind)) ? 'link' : 'secondary'} on='clear'>
              Clear search and filters
            </Act>
          </>
        }
      >
        {rest
          ? loadedSoFar(rest, only)
          : searched && !catalogue?.complete
            ? 'More files are still loading. This page fills in as they arrive.'
            : catalogue
              ? 'Try fewer words, or only a title or an author.'
              : 'Try fewer words, a year or a Gutenberg number.'}
      </Blank>
    );
  }
  if (kind && route !== 'saved' && catalogue?.ready && !heldBy(library)[kinds.indexOf(kind)]) {
    const lists = unread(library.lists, kind);
    return lists.length ? <NoneSoFar kind={kind} library={library} lists={lists} /> : <NoneYet kind={kind} library={library} />;
  }
  if (!mac && route !== 'saved')
    return (
      <Blank
        title='Nothing here yet'
        icon='layers'
        action={
          <Act className='secondary' on='route' value='collections'>
            See your collections
          </Act>
        }
      >
        {library.lists.some((l) => l.on)
          ? 'Your collections couldn’t be loaded. Check your connection, then reload the page.'
          : 'Turn on a collection, or add one, to have something to search.'}
      </Blank>
    );
  if (route === 'saved')
    return (
      <Blank
        title='What you save is kept here'
        icon={mac ? 'mac' : 'saved'}
        action={
          <Act className='secondary' on='browse'>
            {mac && !catalogue ? 'Browse editions' : 'Browse files'}
          </Act>
        }
      >
        {mac ? 'Download something to open it without a connection.' : 'Download something to open it here. It stays in this browser.'}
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
        <h2>An archive kept by the people who use it</h2>
        <p>Add a collection to have something to search. Or see how one survives: three start on this Mac, and the first goes offline.</p>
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
      title='Nothing here yet'
      icon='layers'
      action={
        <Act className='secondary' on='add-collection'>
          Add a collection
        </Act>
      }
    >
      Add a collection to have something to search.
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
