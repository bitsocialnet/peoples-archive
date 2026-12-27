// The chosen book or indexer: what it is, who lists it, how to get it and what people say.
import { useEffect, useState } from 'react';
import type { Format } from '../../catalogue/format.ts';
import { placeOf } from '../actions.ts';
import type { Edition, Job, Message } from '../bridge.ts';
import { bytes, day, languageName, number, plural } from '../lib/format.ts';
import { WEB_LIMIT, formatNames, pickFormat } from '../lib/formats.ts';
import type { Sizes } from '../lib/formats.ts';
import { byline, isBusy, isPublic, listedBy, messagesOn, savedCopy } from '../lib/library.ts';
import type { Book, PublicRow } from '../lib/library.ts';
import { bridge, commit, useApp } from '../store.ts';
import type { Shown } from '../store.ts';
import { Act } from './act.tsx';
import { Cover, Dot, Icon, Mark } from './graphics.tsx';
import { People, writer } from './results.tsx';

// About what archive.org sends a web page per second, except for plain text.
const WEB_SPEED = 110_000;

function Heading({ book, opened }: { book: Book; opened: boolean }) {
  const { length } = book.title;
  return (
    <>
      {opened && (
        <Act className='link back' on='shut'>
          <Icon name='back' />
          Back to results
        </Act>
      )}
      <div className='binding'>
        <Cover book={book} />
      </div>
      <header>
        <h2 className={length < 15 ? 'brief' : length > 34 ? 'long' : ''}>{book.title}</h2>
        <p>{byline(book)}</p>
      </header>
    </>
  );
}

const Working = ({ children, stopping }: { children: string; stopping: boolean }) => (
  <div className='working'>
    <span>
      <Dot status='verified' />
      {children}
    </span>
    <Act className='quiet' on='stop' disabled={stopping}>
      <Icon name='stop' /> Stop
    </Act>
  </div>
);
const Receipt = ({ children }: { children: string }) => (
  <div className='receipt'>
    <Icon name='verified' />
    <span>
      {'Verified ' + (window.archive ? 'on this Mac' : 'in this browser')}
      <small>{children}</small>
    </span>
  </div>
);
const Reveal = () => (
  <Act className='quiet' on='reveal'>
    <Icon name='folder' />
    Show in Finder
  </Act>
);
// How the last transfer of this book ended.
function Outcome({ job, failure }: { job: Job | null; failure: string }) {
  if (job?.phase === 'failed')
    return (
      <p className='error' role='alert'>
        {failure}
      </p>
    );
  if (job?.phase === 'cancelled') return <p className='hint'>Transfer cancelled.</p>;
  if (job?.phase === 'complete' && job.action === 'seed') return <p className='hint'>{`Sharing stopped · ${bytes(job.uploaded ?? 0)} sent`}</p>;
  return null;
}

// How large each file is. A list says so for its own torrents. For the archive's
// books the app reads the torrent's file list, unless covers are not fetched from there either.
function useSizes(book: PublicRow, copy?: PublicRow): Sizes | undefined {
  const mayAsk = useApp((s) => s.look.covers === 'all');
  const [found, setFound] = useState<{ id: string; sizes: Sizes }>();
  const { id, listed } = book;
  const isKept = !!copy;
  useEffect(() => {
    if (listed || !(mayAsk || isKept)) return undefined;
    let ended = false;
    // Moving through the list with the arrow keys should not ask about every book.
    const timer = setTimeout(async () => {
      const sizes = await bridge.sizes(id, placeOf(book)).catch(() => false as const);
      if (sizes && !ended) setFound({ id, sizes });
    }, 350);
    return () => {
      ended = true;
      clearTimeout(timer);
    };
    // The same book can arrive as a new object. Only another book asks again.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [id, mayAsk, isKept]);
  if (listed) return Object.fromEntries(listed.map(({ format, path, bytes: size }) => [format, { path, bytes: size }]));
  return found?.id === id ? found.sizes : undefined;
}
const savedFormats = (copy?: PublicRow): Format[] => copy?.formats.filter((f) => copy.files?.[f]) ?? [];

// One button for each file. The text opens here, and the rest in another program.
function Open({ copy, mac }: { copy: PublicRow; mac: boolean }) {
  const formats = savedFormats(copy);
  // The text first: it needs no other program.
  formats.sort((a, b) => Number(b === 'text') - Number(a === 'text'));
  return formats.map((format, i) => {
    const className = i ? 'secondary' : 'primary';
    const [short] = formatNames[format];
    if (format === 'text')
      return (
        <Act key={format} className={className} on='read'>
          <Icon name='book' />
          Read text
        </Act>
      );
    return mac || format === 'pdf' ? (
      <Act key={format} className={className} on='open-file' value={format}>
        <Icon name='book' />
        {'Open ' + short}
      </Act>
    ) : (
      <Act key={format} className={className} on='export' value={format}>
        <Icon name='download' />
        {`Save ${short} file`}
      </Act>
    );
  });
}
// The browser keeps the book out of reach of other programs, so it can be copied out or deleted here.
const Keep = ({ copy, disabled }: { copy: PublicRow; disabled: boolean }) => (
  <>
    {savedFormats(copy)
      .filter((format) => format === 'text' || format === 'pdf')
      .map((format) => (
        <Act key={format} className='quiet' on='export' value={format}>
          <Icon name='download' />
          {`Save ${format === 'text' ? 'text' : 'PDF'} file`}
        </Act>
      ))}
    <Act className='quiet' on='ask-remove' disabled={disabled}>
      <Icon name='close' />
      Remove
    </Act>
  </>
);
const failures: Record<string, string> = {
  timeout: 'Nobody is sharing this book right now, and archive.org didn’t answer. Try again later.',
  network: 'Couldn’t reach other readers or archive.org. Check your internet connection.',
  gone: 'archive.org no longer offers this file, and no reader is sharing it right now.',
  changed: 'archive.org has changed this file since the catalogue was made. Nothing was saved.',
  format: 'The torrent doesn’t hold this format after all. Try another one.',
  size: 'This file is too large for the app.',
  disk: 'The book couldn’t be written to this Mac. Check that there is enough free space.',
  integrity: 'The file failed verification. Nothing was saved.',
  worker: 'The transfer stopped unexpectedly. Try again.',
};
// A page cannot tell a file that is gone from a connection that is down.
const webFailures: Record<string, string> = {
  ...failures,
  network: 'Couldn’t get this from other readers or archive.org. Check your internet connection. The archive may also have stopped offering it.',
  size: 'This file is too large for a browser. The Mac app can get it.',
  disk: 'The browser didn’t save the book. It may be out of space, or this may be a private window.',
  browser: 'This browser can’t connect to other readers.',
};
// Books that archive.org doesn’t have.
const listedFailures: Record<string, string> = {
  timeout: 'Nobody is sharing this book right now. Try again later.',
  network: 'Couldn’t reach other readers. Check your internet connection.',
};
function PublicTransfer({ job }: { job: Job }) {
  const { action, phase, done = 0, total = 0, readers = 0, uploaded = 0 } = job;
  const received = Math.min(done, total);
  const from = readers ? ' · ' + plural(readers, 'reader') : '';
  return (
    <>
      <Working stopping={phase === 'stopping'}>
        {phase === 'stopping'
          ? 'Stopping…'
          : phase === 'seeding'
            ? `Sharing with ${plural(readers, 'reader')} · ${bytes(uploaded)} sent`
            : phase === 'receiving'
              ? bytes(received) + ' of ' + bytes(total) + from
              : action === 'seed'
                ? 'Checking your copy…'
                : 'Finding the book…'}
      </Working>
      {action === 'download' && <progress aria-label='Download' {...(phase === 'receiving' ? { max: total, value: received } : {})} />}
    </>
  );
}
const minutes = (seconds: number) => (seconds < 90 ? 'about a minute' : `about ${Math.round(seconds / 60)} minutes`);
function GetPublic({ book, copy, sizes, disabled }: { book: PublicRow; copy?: PublicRow; sizes?: Sizes; disabled: boolean }) {
  const mac = useApp((s) => s.mac);
  const preferred = useApp((s) => s.format);
  // Once the torrent’s file list is known, only what it really holds is offered.
  const offered = book.formats.filter((f) => !copy?.files?.[f] && (!sizes || sizes[f]));
  const format = pickFormat(offered, preferred);
  if (!format) return null;
  const file = sizes?.[format];
  const isTooLarge = !mac && !!file && file.bytes > WEB_LIMIT;
  const wait = !mac && !book.listed && format !== 'text' && file ? file.bytes / WEB_SPEED : 0;
  const choose = (chosen: Format) => {
    localStorage.setItem('format', chosen);
    commit({ format: chosen });
  };
  const from = book.listed ? 'Comes from other readers' : `Comes from other readers ${mac ? 'and' : 'or'} archive.org`;
  return (
    <>
      <fieldset className='formats' key={book.id}>
        <legend>{copy ? 'More formats' : 'Format'}</legend>
        {offered.map((key) => (
          <label key={key}>
            <input type='radio' name='format' value={key} checked={key === format} onChange={() => choose(key)} />
            <span>{formatNames[key][1]}</span>
            <small>{sizes?.[key] ? bytes(sizes[key].bytes) : ''}</small>
          </label>
        ))}
      </fieldset>
      <Act className={copy ? 'secondary' : 'primary'} on='fetch' value={format} disabled={disabled || isTooLarge}>
        <Icon name='download' />
        {'Download ' + (format === 'text' ? 'plain text' : formatNames[format][0])}
      </Act>
      {isTooLarge ? (
        <p className='hint'>This file is too large for a browser. The Mac app can get it.</p>
      ) : (
        !copy && (
          <p className='hint'>
            {from + (mac ? '. ' : ', and stays in this browser. ')}
            They can see your IP address, and readers can get pieces from you while it downloads.
            {!mac && book.listed && ' A browser can only reach readers whose app supports it, such as our Mac app.'}
          </p>
        )
      )}
      {wait > 20 && file && (
        <p className='hint'>
          {isTooLarge ? 'You can also ' : `If no reader has it, this takes ${minutes(wait)} in a browser. You can also `}
          <a href={`https://archive.org/download/${[book.item, ...file.path.split('/')].map(encodeURIComponent).join('/')}`} target='_blank' rel='noopener noreferrer'>
            get it straight from archive.org
          </a>
          {isTooLarge ? ', without our check.' : ', which is faster but skips our check.'}
        </p>
      )}
    </>
  );
}
function PublicDetail({ book, shown }: { book: PublicRow; shown: Shown }) {
  const mac = useApp((s) => s.mac);
  const { library, opened } = shown;
  const saved = savedCopy(library, book.id);
  const copy = isPublic(saved) ? saved : undefined;
  const sizes = useSizes(book, copy);
  const job = library.job?.id === book.id ? library.job : null;
  const busy = isBusy(library);
  const has = savedFormats(copy).map((format) => (format === 'text' ? 'text' : formatNames[format][0]));
  const facts = [
    ['Language', book.language && languageName(book.language)],
    ['Volume', book.volume],
    ['Saved', copy && `${bytes(copy.bytes ?? 0)}, ${has.join(', ')}`],
  ].filter(([, value]) => value);
  return (
    <div className='record'>
      <Heading book={book} opened={opened} />
      <aside>
        <dl className='facts'>
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </aside>
      <section className='get'>
        {copy && <Receipt>Matches the torrent in the list</Receipt>}
        {copy && <Open copy={copy} mac={mac} />}
        {job && busy ? <PublicTransfer job={job} /> : <GetPublic book={book} copy={copy} sizes={sizes} disabled={busy || library.status === 'syncing'} />}
        <Outcome job={job} failure={{ ...(mac ? failures : webFailures), ...(book.listed && listedFailures) }[job?.reason ?? 'worker']} />
        {copy && !(job && busy) && (
          <div className='tools'>
            {mac && <Reveal />}
            <Act className='quiet' on='seed' disabled={busy}>
              <Icon name='upload' />
              Share book
            </Act>
            {!mac && <Keep copy={copy} disabled={busy} />}
          </div>
        )}
        <Act className='link' on='proof'>
          File details <Icon name='right' />
        </Act>
      </section>
    </div>
  );
}

const editionFailures: Record<string, string> = {
  timeout: 'No seed responded. Try another source or retry later.',
  integrity: 'The file or torrent failed verification. Nothing was saved.',
};
function EditionTransfer({ job }: { job: Job }) {
  const { phase, action, candidates, peer } = job;
  return (
    <>
      <Working stopping={phase === 'stopping'}>
        {phase === 'seeding'
          ? 'Seeding to local peers'
          : phase === 'stopping'
            ? 'Stopping…'
            : action === 'seed'
              ? 'Verifying copy…'
              : candidates
                ? 'Trying ' + plural(candidates, 'peer') + '…'
                : 'Finding BitTorrent peers…'}
      </Working>
      {peer && (
        <p className='hint'>
          Listening on <code id='seed-peer'>{peer}</code>
        </p>
      )}
    </>
  );
}
function EditionActions({ copy, shown }: { copy?: Edition; shown: Shown }) {
  const { status, connected, trial } = shown.library;
  const disabled = isBusy(shown.library) || status === 'syncing';
  const alone = !connected && trial === 'idle';
  if (copy)
    return (
      <div className='tools'>
        <Reveal />
        {copy.canSeed ? (
          <Act className='quiet' on='seed' disabled={disabled}>
            <Icon name='upload' />
            Seed book
          </Act>
        ) : (
          alone && (
            <Act className='quiet' on='trial'>
              <Icon name='nodes' />
              Start private trial
            </Act>
          )
        )}
      </div>
    );
  if (status === 'cached' && alone)
    return (
      <Act className='primary' on='trial'>
        Start private trial <Icon name='right' />
      </Act>
    );
  return (
    <Act className='primary' on='download' disabled={disabled}>
      <Icon name='download' />
      Download with BitTorrent
    </Act>
  );
}
function SourceChoice({ book, source, disabled }: { book: Edition; source: string; disabled: boolean }) {
  const named = (name: string) => book.sources.filter((s) => s.name === name).length;
  return (
    <>
      <div className='source-heading'>
        <label htmlFor='source'>Catalogue source</label>
        <Act className='link' on='proof'>
          Verify source <Icon name='info' />
        </Act>
      </div>
      <div className='source'>
        <select id='source' aria-label='Catalogue source' disabled={disabled} value={source} onChange={({ target }) => commit({ source: target.value })}>
          {book.sources.map(({ key, name }) => (
            <option key={key} value={key}>
              {named(name) > 1 ? name + ' · ' + key.slice(-6) : name}
            </option>
          ))}
        </select>
        <Icon name='down' />
      </div>
    </>
  );
}
function EditionDetail({ book, shown }: { book: Edition; shown: Shown }) {
  const { library, opened, filter, source } = shown;
  const saved = savedCopy(library, book.id);
  const copy = isPublic(saved) ? undefined : saved;
  const job = library.job?.id === book.id ? library.job : null;
  const active = job && isBusy(library) ? job : null;
  const listed = library.rows.find((x) => x.id === book.id) ?? book;
  return (
    <div className='record'>
      <Heading book={book} opened={opened} />
      <aside>
        <section className='holding'>
          <p>
            <People count={listed.sources.length} />
            <b>{listedBy(listed)}</b>
          </p>
          <ul>
            {listed.sources.map(({ key, name }) => (
              <li key={key}>
                <Mark />
                <span>
                  {name}
                  <small>Indexer, lists this edition</small>
                </span>
              </li>
            ))}
            {copy && (
              <li className='you'>
                <Mark />
                <span>
                  You<small>Full copy on this Mac</small>
                </span>
              </li>
            )}
          </ul>
        </section>
        <dl className='facts'>
          <div>
            <dt>Format</dt>
            <dd>Plain text</dd>
          </div>
          <div>
            <dt>Size</dt>
            <dd>{bytes(book.bytes)}</dd>
          </div>
          <div>
            <dt>Edition</dt>
            <dd>{'Gutenberg #' + book.pg}</dd>
          </div>
        </dl>
      </aside>
      <section className='get'>
        {copy ? (
          <Receipt>{`${copy.sources.find((s) => s.key === source)?.name ?? ''} · ${number(copy.downloaded ?? 0)} bytes via BitTorrent`}</Receipt>
        ) : (
          <SourceChoice book={book} source={source} disabled={!!active || !!filter} />
        )}
        {copy && (
          <Act className='primary' on='read'>
            <Icon name='book' />
            Read book
          </Act>
        )}
        {active ? <EditionTransfer job={active} /> : <EditionActions copy={copy} shown={shown} />}
        <Outcome job={job} failure={editionFailures[job?.reason ?? ''] ?? 'The transfer could not finish. Check your copy and try again.'} />
        <Act className='link' on='proof'>
          File details <Icon name='right' />
        </Act>
      </section>
      <Conversation book={book} shown={shown} />
    </div>
  );
}

// Signed text stays text. Only an exact edition link turns into a control of our own.
function Said({ text, pg, rows }: { text: string; pg: number; rows: Edition[] }) {
  const parts = text.split(/https:\/\/www\.gutenberg\.org\/ebooks\/([1-9]\d{0,8})(?!\S*[/?#\d])/g);
  return parts.map((part, i) => {
    if (i % 2 === 0) return part;
    const other = Number(part) !== pg && rows.some((b) => b.pg === Number(part));
    return other ? (
      <Act key={i} className='link' on='edition' value={part}>
        {'Gutenberg #' + part}
      </Act>
    ) : (
      'Gutenberg #' + part
    );
  });
}
function Post({ message: m, under, book, rows }: { message: Message; under: boolean; book: Edition; rows: Edition[] }) {
  return (
    <li className={under ? 'reply' : undefined}>
      <Mark />
      <div>
        <p className='by'>
          <b>{writer(m)}</b>
          <code title={'Signed by ' + m.author}>{'…' + m.author.slice(-6)}</code>
          <time>{day(m.timestamp)}</time>
        </p>
        {m.cid === m.thread ? m.title && <h4>{m.title}</h4> : !under && <p className='to'>{`In reply to “${m.title || 'a post'}”`}</p>}
        {m.text && (
          <p>
            <Said text={m.text} pg={book.pg} rows={rows} />
          </p>
        )}
      </div>
    </li>
  );
}
function Conversation({ book, shown }: { book: Edition; shown: Shown }) {
  const { connected, title, rows } = shown.library;
  const list = messagesOn(shown.messages, book);
  return (
    <section className='talk'>
      <h3>
        What readers say{list.length > 0 && ' '}
        {list.length > 0 && <small>{list.length}</small>}
      </h3>
      {list.length > 0 ? (
        <ul>
          {list.map((m) => (
            <Post key={m.cid} message={m} under={m.cid !== m.thread && list.some((x) => x.cid === m.thread)} book={book} rows={rows} />
          ))}
        </ul>
      ) : (
        <p className='hint'>
          {connected
            ? `Nobody has written about this edition yet. Posts in ${title || 'this community'} appear here when they link to Gutenberg #${book.pg}.`
            : 'Connect to Bitsocial to see what people say about this edition.'}
        </p>
      )}
    </section>
  );
}

export function Details({ shown }: { shown: Shown }) {
  const { book } = shown;
  if (!book) return null;
  return isPublic(book) ? <PublicDetail book={book} shown={shown} /> : <EditionDetail book={book} shown={shown} />;
}
