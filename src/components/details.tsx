// The chosen book or indexer: what it is, who lists it, how to get it and what people say.
import type { ReactNode } from 'react';
import type { Edition, Job, Kind, Message } from '../bridge.ts';
import { bytes, day, languageName, number, plural } from '../lib/format.ts';
import { byline, isBusy, isPublic, labels, listedBy, messagesOn, savedCopy } from '../lib/library.ts';
import type { Book, Indexer, PublicRow } from '../lib/library.ts';
import { commit, useApp } from '../store.ts';
import type { Shown } from '../store.ts';
import { Act } from './act.tsx';
import { Cover, Dot, Icon, Mark } from './graphics.tsx';
import { People, writer } from './results.tsx';

export const formats: Record<Kind, string> = { pdf: 'Scanned pages (PDF)', text: 'Plain text' };
const kinds: Kind[] = ['pdf', 'text'];

export const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <>
    <dt>{label}</dt>
    <dd>{children}</dd>
  </>
);

const explanation = {
  verified: 'The signed announcement matches the catalogue retrieved from IPFS. Check the publisher key before trusting an indexer.',
  unavailable: 'The signed announcement remains on Bitsocial. The snapshot could not be retrieved from IPFS.',
  cached: 'The last saved catalogue passed local verification. Its peers may have gone offline.',
  checking: 'The announcement is signed. Checking the catalogue on IPFS.',
  invalid: 'The snapshot did not pass the catalogue checks. No books were imported.',
  conflict: 'This key announced competing catalogues at the same revision. Neither was imported.',
};
function IndexDetail({ indexer: i, shown }: { indexer: Indexer; shown: Shown }) {
  if (i.status === 'included') {
    const { catalogue } = shown.library;
    return (
      <div className='index-detail'>
        <Mark />
        <h2>{i.name}</h2>
        <p className='statusline'>
          <Dot status='verified' />
          {labels.included}
        </p>
        <p>
          A list of scanned books from archive.org. The app comes with it, so you can search before connecting to anyone. It is a list only: the books come from other
          readers or from archive.org.
        </p>
        <Act className='primary' on='filter' value={i.key} disabled={!i.available}>
          {'Browse ' + plural(i.available, 'book')}
          <Icon name='right' />
        </Act>
        {catalogue && (
          <dl>
            <Fact label='Copyright'>{catalogue.rights.basis}</Fact>
            <Fact label='Country'>{`United States rules, books up to ${catalogue.rights.publishedUpTo}. Other countries can differ.`}</Fact>
            <Fact label='Made on'>{catalogue.created}</Fact>
          </dl>
        )}
      </div>
    );
  }
  return (
    <div className={i.available ? 'index-detail' : 'index-detail away'}>
      <Mark />
      <h2>{i.name}</h2>
      <p className='statusline'>
        <Dot status={i.status} />
        {labels[i.status]}
      </p>
      <p>{explanation[i.status]}</p>
      {i.available > 0 && (
        <Act className='primary' on='filter' value={i.key}>
          {'Browse ' + plural(i.available, 'edition')}
          <Icon name='right' />
        </Act>
      )}
      <dl>
        <Fact label='Publisher key'>{i.key}</Fact>
        <Fact label='Bitsocial post'>{i.post}</Fact>
        <Fact label='IPFS catalogue'>{i.cid}</Fact>
        <Fact label='Revision'>{`${i.revision} · ${plural(i.count, 'listed edition')}`}</Fact>
        <Fact label='Catalogue SHA-256'>{i.sha256}</Fact>
      </dl>
    </div>
  );
}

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
      Verified on this Mac<small>{children}</small>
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

const failures: Record<string, string> = {
  timeout: 'Nobody is sharing this book right now, and archive.org didn’t answer. Try again later.',
  network: 'Couldn’t reach other readers or archive.org. Check your internet connection.',
  gone: 'archive.org no longer offers this file, and no reader is sharing it right now.',
  changed: 'archive.org has changed this file since the catalogue was made. Nothing was saved.',
  format: 'This book doesn’t come in this format. Try the other one.',
  size: 'This file is too large for the app.',
  disk: 'The book couldn’t be written to this Mac. Check that there is enough free space.',
  integrity: 'The file failed verification. Nothing was saved.',
  worker: 'The transfer stopped unexpectedly. Try again.',
};
function PublicTransfer({ job }: { job: Job }) {
  const { action, phase, done = 0, total = 0, readers = 0, uploaded = 0 } = job;
  const received = Math.min(done, total);
  const from = readers ? ' from ' + plural(readers, 'reader') + ' and archive.org' : '';
  return (
    <>
      <Working stopping={phase === 'stopping'}>
        {phase === 'stopping'
          ? 'Stopping…'
          : phase === 'seeding'
            ? `Sharing with ${plural(readers, 'reader')} · ${bytes(uploaded)} sent`
            : phase === 'receiving'
              ? `${bytes(received)} of ${bytes(total)}${from}`
              : action === 'seed'
                ? 'Checking your copy…'
                : 'Finding the book…'}
      </Working>
      {action === 'download' && <progress aria-label='Download' {...(phase === 'receiving' ? { max: total, value: received } : {})} />}
    </>
  );
}
function GetPublic({ book, copy, disabled }: { book: PublicRow; copy?: PublicRow; disabled: boolean }) {
  const format = useApp((s) => s.format);
  const missing = kinds.filter((kind) => !copy?.files?.[kind]);
  if (!missing.length) return null;
  const kind = missing.includes(format) ? format : missing[0];
  if (copy)
    return (
      <Act className='secondary' on='fetch' value={kind} disabled={disabled}>
        <Icon name='download' />
        {'Also get the ' + (kind === 'pdf' ? 'scanned pages (PDF)' : 'plain text')}
      </Act>
    );
  const choose = (chosen: Kind) => {
    localStorage.setItem('format', chosen);
    commit({ format: chosen });
  };
  return (
    <>
      <fieldset className='formats' key={book.id}>
        <legend>Format</legend>
        {kinds.map((key) => (
          <label key={key}>
            <input type='radio' name='format' value={key} checked={key === kind} onChange={() => choose(key)} />
            <span>{formats[key]}</span>
          </label>
        ))}
      </fieldset>
      <Act className='primary' on='fetch' value={kind} disabled={disabled}>
        <Icon name='download' />
        Download
      </Act>
      <p className='hint'>Comes from other readers and archive.org. They can see your IP address, and readers can get pieces from you while it downloads.</p>
    </>
  );
}
function PublicDetail({ book, shown }: { book: PublicRow; shown: Shown }) {
  const mac = useApp((s) => s.mac);
  const { library, opened } = shown;
  const saved = savedCopy(library, book.id);
  const copy = isPublic(saved) ? saved : undefined;
  const files = copy?.files ?? {};
  const job = library.job?.id === book.id ? library.job : null;
  const busy = isBusy(library);
  const has = kinds.filter((kind) => files[kind]).map((kind) => (kind === 'pdf' ? 'PDF' : 'text'));
  const facts = [
    ['Language', book.language && languageName(book.language)],
    ['Volume', book.volume],
    ['Saved', copy && `${bytes(copy.bytes ?? 0)}, ${has.join(' and ')}`],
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
        {copy && <Receipt>Matches the torrent in the catalogue</Receipt>}
        {files.pdf && (
          <Act className='primary' on='open-pdf'>
            <Icon name='book' />
            Open PDF
          </Act>
        )}
        {files.text && (
          <Act className={files.pdf ? 'secondary' : 'primary'} on='read'>
            <Icon name='book' />
            Read text
          </Act>
        )}
        {!mac ? (
          <p className='hint'>Books travel between readers over BitTorrent, which a browser can’t join. Get this one with the Mac app.</p>
        ) : job && busy ? (
          <PublicTransfer job={job} />
        ) : (
          <GetPublic book={book} copy={copy} disabled={busy || library.status === 'syncing'} />
        )}
        <Outcome job={job} failure={failures[job?.reason ?? 'worker']} />
        {copy && !(job && busy) && (
          <div className='tools'>
            <Reveal />
            <Act className='quiet' on='seed' disabled={busy}>
              <Icon name='upload' />
              Share book
            </Act>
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
  const { indexer, book } = shown;
  if (indexer) return <IndexDetail indexer={indexer} shown={shown} />;
  if (!book) return null;
  return isPublic(book) ? <PublicDetail book={book} shown={shown} /> : <EditionDetail book={book} shown={shown} />;
}
