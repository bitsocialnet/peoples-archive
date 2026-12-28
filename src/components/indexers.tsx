// Who publishes the lists, what the app knows about each one, and which ones it uses.
import { useState } from 'react';
import type { ReactNode } from 'react';
import { BUILT_IN } from '../../catalogue/format.ts';
import type { MirrorOutcome } from '../bridge.ts';
import { day, number, plural, short } from '../lib/format.ts';
import { linkTo } from '../lib/address.ts';
import { isList, labels, subjectId } from '../lib/library.ts';
import type { Indexer, Library, List } from '../lib/library.ts';
import { bridge, useApp } from '../store.ts';
import type { Shown } from '../store.ts';
import { Act } from './act.tsx';
import { Dot, Icon, Mark } from './graphics.tsx';
import { summary, writer } from './results.tsx';

export const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <>
    <dt>{label}</dt>
    <dd>{children}</dd>
  </>
);

type Trial = Exclude<Indexer, List>;
const about: Record<Trial['status'], string> = {
  verified: 'Its signed announcement matches the catalogue on IPFS. Check the publisher key before trusting an indexer.',
  unavailable: 'Its signed announcement is still on Bitsocial, but the catalogue could not be retrieved from IPFS.',
  cached: 'The last saved catalogue passed verification on this Mac. Whoever shares it may be offline.',
  checking: 'The announcement is signed. Checking the catalogue on IPFS.',
  invalid: 'The catalogue did not pass its checks. No books were imported.',
  conflict: 'This key announced two different catalogues as the same revision. Neither was imported.',
};
// Only what the reader might wonder about.
const states: Partial<Record<List['status'], string>> = {
  network: 'Its publisher and the places it names didn’t answer. The app tries again when you open it.',
  integrity: 'What arrived isn’t what its publisher signed, so the app didn’t use it.',
  format: 'The app can’t read this list. A newer version of the app might.',
  gone: 'Its publisher or the community took the post back, so its books no longer show up.',
  broken: 'This list couldn’t be loaded. Reopen the app to try again.',
};

function ListFacts({ list: { key, created, rights, from, directUrl } }: { list: List }) {
  const mac = useApp((s) => s.mac);
  return (
    <dl>
      {rights && (
        <>
          <Fact label='Copyright'>{rights.basis}</Fact>
          <Fact label='Country'>{`United States rules, books up to ${rights.publishedUpTo}. Other countries can differ.`}</Fact>
        </>
      )}
      {created && <Fact label='Made on'>{created}</Fact>}
      {from ? (
        <>
          <Fact label='Posted in'>{from.title || from.community}</Fact>
          <Fact label='Posted on'>{day(from.timestamp)}</Fact>
          <Fact label='Publisher key'>{from.author}</Fact>
          <Fact label='Community'>{mac ? from.community : <a href={linkTo(from.community)}>{from.community}</a>}</Fact>
          <Fact label='Comes from'>{from.at.length ? from.at.join(', ') : 'The post itself'}</Fact>
          <Fact label='Bitsocial post'>{from.post}</Fact>
          {from.sha256 && <Fact label='SHA-256'>{from.sha256}</Fact>}
        </>
      ) : directUrl ? (
        <Fact label='Direct mirror / shard'>{directUrl}</Fact>
      ) : (
        <Fact label='Comes from'>{`The app itself. Its books are on ${key}.`}</Fact>
      )}
    </dl>
  );
}
const TrialFacts = ({ indexer: i }: { indexer: Trial }) => (
  <dl>
    <Fact label='Publisher key'>{i.key}</Fact>
    <Fact label='Bitsocial post'>{i.post}</Fact>
    <Fact label='IPFS catalogue'>{i.cid}</Fact>
    <Fact label='Revision'>{i.revision}</Fact>
    <Fact label='Catalogue SHA-256'>{i.sha256}</Fact>
  </dl>
);
// Order, on or off, mirror, continue, share link, and remove. The list that comes with the app is no exception.
function Manage({ list, at, of }: { list: List; at: number; of: number }) {
  const { key, name, on, status, from } = list;
  const [mirrorMsg, setMirrorMsg] = useState('');
  const [mirroring, setMirroring] = useState(false);
  const [copied, setCopied] = useState(false);
  const offline = status === 'network' || status === 'gone';

  const saveMirror = async () => {
    if (!bridge.mirrorList) return;
    setMirroring(true);
    setMirrorMsg('');
    const res = await bridge.mirrorList(key).catch((): MirrorOutcome => ({ ok: false, reason: 'worker' }));
    setMirroring(false);
    if (res.ok) setMirrorMsg(`Saved mirror (${plural(res.count ?? list.count, 'book')}${res.missingParts ? `, ${res.missingParts} parts missing` : ''}).`);
    else if (res.reason !== 'cancelled') setMirrorMsg('Wait for the list to finish loading before mirroring.');
  };

  const copyLink = async () => {
    if (!from) return;
    await navigator.clipboard?.writeText(linkTo(from.community)).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className='manage'>
      {of > 1 && (
        <>
          <Act className='icon' on='move-up' value={key} disabled={at === 0} aria-label={`Move ${name} up`} title='Move up'>
            <Icon name='up' />
          </Act>
          <Act className='icon' on='move-down' value={key} disabled={at === of - 1} aria-label={`Move ${name} down`} title='Move down'>
            <Icon name='down' />
          </Act>
        </>
      )}
      <label className='switch'>
        <input type='checkbox' role='switch' checked={on} onChange={({ target }) => void bridge.turn(key, target.checked)} aria-label={'Use ' + name} />
        {on ? 'On' : 'Off'}
      </label>
      {bridge.continueList && (
        <Act className={offline ? 'secondary' : 'quiet'} on='continue-list' value={key} aria-label={'Continue ' + name}>
          <Icon name='upload' />
          Continue list
        </Act>
      )}
      {bridge.mirrorList && (
        <button type='button' className='quiet' disabled={mirroring} onClick={() => void saveMirror()} aria-label={'Mirror ' + name}>
          <Icon name='download' />
          {mirroring ? 'Mirroring…' : 'Mirror'}
        </button>
      )}
      {from && (
        <button type='button' className='quiet' onClick={() => void copyLink()} aria-label={'Copy link to ' + name}>
          <Icon name={copied ? 'check' : 'copy'} />
          {copied ? 'Copied' : 'Share link'}
        </button>
      )}
      <Act className='quiet' on='ask-drop' value={key} aria-label={'Remove ' + name}>
        Remove
      </Act>
      {mirrorMsg && (
        <span className='hint' role='status'>
          {mirrorMsg}
        </span>
      )}
    </div>
  );
}

function Entry({ indexer: i, selected, children }: { indexer: Indexer; selected: boolean; children?: ReactNode }) {
  const own = isList(i);
  const said = own ? i.about : about[i.status];
  return (
    <article className={i.available ? 'indexer' : 'indexer away'}>
      <Mark />
      <div>
        <h2>{i.name}</h2>
        {said && <p>{said}</p>}
        {own && states[i.status] && <p className='state'>{states[i.status]}</p>}
        <p className='statusline'>
          <Dot status={i.status} />
          <span>{own && i.status === 'loading' ? `${labels.loading}: ${number(i.ready)} of ${number(i.count)}` : labels[i.status]}</span>
          {own ? i.from && <span className='origin'>{`Posted in ${i.from.title || short(i.from.community)}`}</span> : <code>{short(i.key)}</code>}
        </p>
      </div>
      <p className='tally'>
        <b>{number(i.count)}</b>
        {own ? (i.count === 1 ? 'book' : 'books') : i.count === 1 ? 'edition' : 'editions'}
      </p>
      {i.available > 0 && (
        <Act className='secondary' on='filter' value={i.key} aria-label={'Browse ' + i.name}>
          Browse
        </Act>
      )}
      <details open={selected || undefined}>
        <summary>
          Details <Icon name='right' />
        </summary>
        {own ? <ListFacts list={i} /> : <TrialFacts indexer={i} />}
      </details>
      {children}
    </article>
  );
}

function Lately({ library: { talk, talked, rows } }: { library: Library }) {
  const latest = [...talk].sort((a, b) => b.timestamp - a.timestamp).slice(0, 3);
  if (!latest.length) return null;
  return (
    <section className='lately'>
      <h2>Lately</h2>
      <ul>
        {latest.map((m) => {
          const book = [...rows, ...talked].find((b) => m.about.includes(subjectId(b)));
          return (
            <li key={m.cid}>
              <Mark />
              <div>
                <p className='by'>
                  <b>{writer(m)}</b>
                  {book && (
                    <Act className='link' on='about' value={book.id}>
                      {[book.title, book.year].filter(Boolean).join(', ')}
                    </Act>
                  )}
                  <time>{day(m.timestamp)}</time>
                </p>
                <p>{summary(m)}</p>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function Indexers({ shown: { library, indexers, selection } }: { shown: Shown }) {
  const mac = useApp((s) => s.mac);
  const { lists } = library;
  return (
    <div className='indexers'>
      <header>
        <h1>Indexers</h1>
        <p>
          An indexer is a list of books that somebody publishes. Add the ones you trust, and put them in order: when two describe the same book, the first one counts. If
          one disappears, anyone who has its list can publish it again.
        </p>
        <div className='tools'>
          <Act className='primary' on='add-indexer'>
            <Icon name='plus' />
            Add an indexer
          </Act>
          {bridge.publishList && (
            <Act className='secondary' on='publish-indexer'>
              <Icon name='upload' />
              Publish a list
            </Act>
          )}
          {bridge.inspectCollection && (
            <Act className='secondary' on='browse-collection'>
              <Icon name='books' />
              Browse collection
            </Act>
          )}
          <Act className='quiet' on='directories'>
            <Icon name='compass' />
            Browse directories
          </Act>
          {lists.some((l) => l.from) && (
            <Act className='quiet' on='check-lists'>
              <Icon name='refresh' />
              Check for new versions
            </Act>
          )}
          {library.canRestore && (
            <Act className='quiet' on='add-list' value={BUILT_IN}>
              Put back the Internet Archive list
            </Act>
          )}
        </div>
      </header>
      {indexers.map((i) => (
        <Entry key={i.key} indexer={i} selected={i.key === selection}>
          {isList(i) && <Manage list={i} at={lists.findIndex((l) => l.key === i.key)} of={lists.length} />}
        </Entry>
      ))}
      {!indexers.length && <p>No indexer matches.</p>}
      <Lately library={library} />
      {mac && library.trial === 'idle' && (
        <section className='lately'>
          <h2>Private trial</h2>
          <p>See how indexers work with a few that run only on this Mac.</p>
          <Act className='secondary' on='connect'>
            Try it
          </Act>
        </section>
      )}
    </div>
  );
}
