// Who publishes the catalogues, and what the app knows about each one.
import type { ReactNode } from 'react';
import { day, number, short } from '../lib/format.ts';
import { BUILT_IN, labels } from '../lib/library.ts';
import type { Indexer, Library } from '../lib/library.ts';
import { useApp } from '../store.ts';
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

const about: Record<Indexer['status'], string> = {
  included: 'Scanned books from archive.org. The list comes with the app, so you can search it before connecting to anyone.',
  verified: 'Its signed announcement matches the catalogue on IPFS. Check the publisher key before trusting an indexer.',
  unavailable: 'Its signed announcement is still on Bitsocial, but the catalogue could not be retrieved from IPFS.',
  cached: 'The last saved catalogue passed verification on this Mac. Whoever shares it may be offline.',
  checking: 'The announcement is signed. Checking the catalogue on IPFS.',
  invalid: 'The catalogue did not pass its checks. No books were imported.',
  conflict: 'This key announced two different catalogues as the same revision. Neither was imported.',
};

function Facts({ indexer: i, library: { catalogue } }: { indexer: Indexer; library: Library }) {
  if (i.status === 'included')
    return (
      catalogue && (
        <dl>
          <Fact label='Copyright'>{catalogue.rights.basis}</Fact>
          <Fact label='Country'>{`United States rules, books up to ${catalogue.rights.publishedUpTo}. Other countries can differ.`}</Fact>
          <Fact label='Made on'>{catalogue.created}</Fact>
        </dl>
      )
    );
  return (
    <dl>
      <Fact label='Publisher key'>{i.key}</Fact>
      <Fact label='Bitsocial post'>{i.post}</Fact>
      <Fact label='IPFS catalogue'>{i.cid}</Fact>
      <Fact label='Revision'>{i.revision}</Fact>
      <Fact label='Catalogue SHA-256'>{i.sha256}</Fact>
    </dl>
  );
}

function Entry({ indexer: i, library, selected }: { indexer: Indexer; library: Library; selected: boolean }) {
  return (
    <article className={i.available ? 'indexer' : 'indexer away'}>
      <Mark />
      <div>
        <h2>{i.name}</h2>
        <p>{about[i.status]}</p>
        <p className='statusline'>
          <Dot status={i.status} />
          <span>{labels[i.status]}</span>
          <code>{i.key === BUILT_IN ? i.key : short(i.key)}</code>
        </p>
      </div>
      <p className='tally'>
        <b>{number(i.count)}</b>
        {i.key === BUILT_IN ? 'books' : i.count === 1 ? 'edition' : 'editions'}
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
        <Facts indexer={i} library={library} />
      </details>
    </article>
  );
}

function Lately({ library: { talk, rows } }: { library: Library }) {
  const latest = [...talk].sort((a, b) => b.timestamp - a.timestamp).slice(0, 3);
  if (!latest.length) return null;
  return (
    <section className='lately'>
      <h2>Lately</h2>
      <ul>
        {latest.map((m) => {
          const book = rows.find((b) => m.about.includes(b.pg));
          return (
            <li key={m.cid}>
              <Mark />
              <div>
                <p className='by'>
                  <b>{writer(m)}</b>
                  {book && (
                    <Act className='link' on='edition' value={String(book.pg)}>
                      {`${book.title}, ${book.year}`}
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
  const isAlone = library.indexes.every((i) => i.key === BUILT_IN);
  return (
    <div className='indexers'>
      <header>
        <h1>Indexers</h1>
        <p>
          An indexer is a catalogue that somebody publishes. Nobody can take one away for good. When it goes offline, anyone who has the catalogue can publish it again.
        </p>
      </header>
      {indexers.map((i) => (
        <Entry key={i.key} indexer={i} library={library} selected={i.key === selection} />
      ))}
      <Lately library={library} />
      {isAlone && (
        <section className='lately'>
          <h2>Catalogues from readers</h2>
          <p>Readers can publish catalogues of their own in a Bitsocial community, and those appear here too. The first public community isn’t open yet.</p>
          {mac && (
            <Act className='secondary' on='connect'>
              Connect to Bitsocial
            </Act>
          )}
        </section>
      )}
    </div>
  );
}
