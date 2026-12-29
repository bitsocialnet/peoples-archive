// The chosen book: what it is, who has it, how to get it and what people say.
import { useEffect, useState } from 'react';
import { formatsOf } from '../../catalogue/format.ts';
import type { Format } from '../../catalogue/format.ts';
import { placeOf } from '../actions.ts';
import type { Edition, Job } from '../bridge.ts';
import { bytes, languageName, people } from '../lib/format.ts';
import { WEB_LIMIT, formatNames, pickFormat } from '../lib/formats.ts';
import type { Sizes } from '../lib/formats.ts';
import { kindNames, nounOf, titled } from '../lib/kinds.ts';
import { byline, isBusy, isPublic, kindAs, listedBy, savedCopy } from '../lib/library.ts';
import type { Book, PublicRow } from '../lib/library.ts';
import { bridge, commit, useApp } from '../store.ts';
import type { Shown } from '../store.ts';
import { Act } from './act.tsx';
import { Cover, Dot, Icon, Mark } from './graphics.tsx';
import { People } from './results.tsx';
import { Media, playable } from './media.tsx';
import { Conversation } from './talk.tsx';

// The least that archive.org usually sends a web page per second, except for plain text. It can be much more.
const WEB_SPEED = 110_000;

function Heading({ book, opened }: { book: Book; opened: boolean }) {
  const kind = kindAs(book);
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
        <p>{[kind !== 'book' && titled(kind), byline(book)].filter(Boolean).join(', ')}</p>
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
      {'Saved ' + (window.archive ? 'on this Mac' : 'in this browser')}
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

// One button for each file. Texts, sound, films and pictures open here, and the rest in another program.
function Open({ copy, mac }: { copy: PublicRow; mac: boolean }) {
  // Nobody should start a program by accident, so those are only shown in their folder.
  const formats = savedFormats(copy).filter((f) => !mac || !formatsOf.software.includes(f));
  const media = mac ? undefined : playable(copy);
  // The text first: it needs no other program.
  formats.sort((a, b) => Number(b === 'text') - Number(a === 'text'));
  const buttons = formats.map((format, i) => {
    const className = i || media ? 'secondary' : 'primary';
    const [short] = formatNames[format];
    if (format === 'text')
      return (
        <Act key={format} className={className} on='read'>
          <Icon name='book' />
          Read
        </Act>
      );
    return mac || format === 'pdf' ? (
      <Act key={format} className={className} on='open-file' value={format}>
        <Icon name={kindAs(copy) === 'book' ? 'book' : kindNames[kindAs(copy)].page} />
        {'Open ' + short}
      </Act>
    ) : (
      <Act key={format} className={className} on='export' value={format}>
        <Icon name='download' />
        {`Save ${short} file`}
      </Act>
    );
  });
  return (
    <>
      {media && <Media key={copy.id + ' ' + media} copy={copy} />}
      {buttons}
    </>
  );
}
// The browser keeps the file out of reach of other programs, so it can be copied out or deleted here.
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
  timeout: 'Nobody is sharing this right now, and archive.org didn’t answer. Try again later.',
  network: 'Couldn’t reach other people or archive.org. Check your internet connection.',
  gone: 'archive.org no longer offers this file, and nobody is sharing it right now.',
  changed: 'archive.org has changed this file since the collection was made. Nothing was saved.',
  format: 'This doesn’t come in that format after all. Try another one.',
  size: 'This file is too large for the app.',
  disk: 'The file couldn’t be written to this Mac. Check that there is enough free space.',
  integrity: 'What arrived isn’t the right file. Nothing was saved.',
  worker: 'The transfer stopped unexpectedly. Try again.',
};
// A page cannot tell a file that is gone from a connection that is down.
const webFailures: Record<string, string> = {
  ...failures,
  network: 'Couldn’t get this from other people or archive.org. Check your internet connection. The archive may also have stopped offering it.',
  size: 'This file is too large for a browser. Another format may be smaller.',
  disk: 'The browser didn’t save the file. It may be out of space, or this may be a private window.',
  browser: 'This browser can’t connect to other people.',
};
// Files that archive.org doesn’t have.
const listedFailures: Record<string, string> = {
  timeout: 'Nobody is sharing this right now. Try again later.',
  network: 'Couldn’t reach other people. Check your internet connection.',
};
function PublicTransfer({ job }: { job: Job }) {
  const { action, phase, done = 0, total = 0, readers = 0, uploaded = 0 } = job;
  const received = Math.min(done, total);
  const from = readers ? ' · ' + people(readers) : '';
  return (
    <>
      <Working stopping={phase === 'stopping'}>
        {phase === 'stopping'
          ? 'Stopping…'
          : phase === 'seeding'
            ? `Sharing with ${people(readers)} · ${bytes(uploaded)} sent`
            : phase === 'receiving'
              ? bytes(received) + ' of ' + bytes(total) + from
              : action === 'seed'
                ? 'Checking your copy…'
                : 'Finding the file…'}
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
  const missing = book.formats.filter((f) => !copy?.files?.[f] && (!sizes || sizes[f]));
  // Plain text opens right here. The other formats are files for a reading app.
  const canRead = missing.includes('text');
  const offered = missing.filter((f) => f !== 'text');
  // A browser can only take in files up to a size, so another format may be the better first choice.
  const fits = offered.filter((f) => mac || (sizes?.[f]?.bytes ?? 0) <= WEB_LIMIT);
  const [picked, setPicked] = useState<Format>();
  const format = offered.some((f) => f === picked) ? picked : pickFormat(fits.length ? fits : offered, preferred);
  if (!format && !canRead) return null;
  const file = format && sizes?.[format];
  const isTooLarge = !mac && !!file && file.bytes > WEB_LIMIT;
  const wait = !mac && !book.listed && file ? file.bytes / WEB_SPEED : 0;
  const choose = (chosen: Format) => {
    localStorage.setItem('format', chosen);
    commit({ format: chosen });
    setPicked(chosen);
  };
  const isDirect = !book.btih && !!book.listed?.every((f) => !!f.url);
  const directUrl = isDirect ? book.listed?.find((f) => f.format === (format ?? 'text'))?.url : undefined;
  const from = isDirect ? 'Comes from the site that publishes it' : book.listed ? 'Comes from other people' : `Comes from other people ${mac ? 'and' : 'or'} archive.org`;
  return (
    <>
      {canRead && (
        <Act className={copy ? 'secondary' : 'primary'} on='read' value={book.id} disabled={disabled}>
          <Icon name='book' />
          Read
        </Act>
      )}
      {format && (
        <>
          <fieldset className='formats' key={book.id}>
            <legend>{copy || canRead ? 'Or download it' : 'Format'}</legend>
            {offered.map((key) => (
              <label key={key}>
                <input type='radio' name='format' value={key} checked={key === format} onChange={() => choose(key)} />
                <span>{formatNames[key][1]}</span>
                <small>{sizes?.[key]?.bytes ? bytes(sizes[key].bytes) : ''}</small>
              </label>
            ))}
          </fieldset>
          <Act className={copy || canRead ? 'secondary' : 'primary'} on='fetch' value={format} disabled={disabled || isTooLarge}>
            <Icon name='download' />
            {'Download ' + formatNames[format][0]}
          </Act>
        </>
      )}
      {directUrl && (
        <Act className='secondary' on='open-source-url' value={directUrl}>
          <Icon name='globe' />
          Open the original
        </Act>
      )}
      {isTooLarge ? (
        <p className='hint'>This file is too large for a browser.</p>
      ) : (
        !copy && (
          <p className='hint'>
            {from + (mac ? '. ' : ', and stays in this browser. ')}
            {isDirect
              ? 'If that site doesn’t let the app read it, open the original instead.'
              : 'They can see your IP address, and other people can get pieces from you while it downloads.'}
            {!mac && book.listed && !isDirect && ' A browser can only reach some of them. The Mac app reaches more.'}
          </p>
        )
      )}
      {wait > 20 && file && (
        <p className='hint'>
          {isTooLarge ? 'You can also ' : `If nobody else has it, this can take ${minutes(wait)} in a browser. You can also `}
          <a href={`https://archive.org/download/${[book.item, ...file.path.split('/')].map(encodeURIComponent).join('/')}`} target='_blank' rel='noopener noreferrer'>
            get it straight from archive.org
          </a>
          {isTooLarge ? '.' : ', which is faster.'}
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
  const isDirect = !book.btih && !!book.listed?.every((f) => !!f.url);
  const facts = [
    ['Language', book.language && languageName(book.language)],
    [book.kind === 'music' ? 'Album' : book.kind && book.kind !== 'paper' ? 'Part of' : 'Volume', book.volume],
    ['DOI', book.doi],
    ['Saved', copy && `${bytes(copy.bytes ?? 0)}, ${has.join(', ')}`],
  ].filter(([, value]) => value);
  return (
    <div className='record' data-kind={kindAs(book)}>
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
        {copy && <Receipt>{isDirect ? 'From the site that publishes it' : 'Checked: exactly the file it should be'}</Receipt>}
        {copy && <Open copy={copy} mac={mac} />}
        {job && busy ? <PublicTransfer job={job} /> : <GetPublic key={book.id} book={book} copy={copy} sizes={sizes} disabled={busy || library.status === 'syncing'} />}
        <Outcome job={job} failure={{ ...(mac ? failures : webFailures), ...(book.listed && !isDirect && listedFailures) }[job?.reason ?? 'worker']} />
        {copy && !(job && busy) && (
          <div className='tools'>
            {mac && <Reveal />}
            {copy.canSeed !== false && (
              <Act className='quiet' on='seed' disabled={busy}>
                <Icon name='upload' />
                {'Share this ' + nounOf(kindAs(book))}
              </Act>
            )}
            {!mac && <Keep copy={copy} disabled={busy} />}
          </div>
        )}
        <div className='detail-links'>
          <Act className='link' on='proof'>
            Technical details
          </Act>
          <Act className='link' on='report-listing'>
            Report a problem
          </Act>
        </div>
      </section>
      <Conversation book={book} shown={shown} />
    </div>
  );
}

const editionFailures: Record<string, string> = {
  timeout: 'Nobody who has it answered. Try another source, or try again later.',
  integrity: 'What arrived isn’t the right file. Nothing was saved.',
};
function EditionTransfer({ job }: { job: Job }) {
  const { phase, action, candidates, peer } = job;
  return (
    <>
      <Working stopping={phase === 'stopping'}>
        {phase === 'seeding'
          ? 'Sharing on this Mac'
          : phase === 'stopping'
            ? 'Stopping…'
            : action === 'seed'
              ? 'Checking your copy…'
              : candidates
                ? 'Asking ' + people(candidates) + '…'
                : 'Finding the book…'}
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
            Share book
          </Act>
        ) : (
          alone && (
            <Act className='quiet' on='trial'>
              <Icon name='layers' />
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
        <label htmlFor='source'>Get it from</label>
      </div>
      <div className='source'>
        <select id='source' aria-label='Get it from' disabled={disabled} value={source} onChange={({ target }) => commit({ source: target.value })}>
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
                  <small>Has this edition</small>
                </span>
              </li>
            ))}
            {copy && (
              <li className='you'>
                <Mark />
                <span>
                  You<small>Saved on this Mac</small>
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
          <Receipt>{`${copy.sources.find((s) => s.key === source)?.name ?? ''} · ${bytes(copy.downloaded ?? 0)} with BitTorrent`}</Receipt>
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
          Technical details
        </Act>
      </section>
      <Conversation book={book} shown={shown} />
    </div>
  );
}

export function Details({ shown }: { shown: Shown }) {
  const { book } = shown;
  if (!book) return null;
  return isPublic(book) ? <PublicDetail book={book} shown={shown} /> : <EditionDetail book={book} shown={shown} />;
}
