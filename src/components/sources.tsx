// The sources that the reader searches: what each one is, and what can be done with it.
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { MirrorOutcome } from '../bridge.ts';
import { linkTo } from '../lib/address.ts';
import { day, number, plural, short } from '../lib/format.ts';
import { kinds } from '../../catalogue/format.ts';
import { count as countOf } from '../lib/kinds.ts';
import { holds, isList, labels, topicName } from '../lib/library.ts';
import type { Indexer, Library, List } from '../lib/library.ts';
import { bridge, useApp } from '../store.ts';
import type { Shown } from '../store.ts';
import { Act } from './act.tsx';
import { Badge, Dot, Icon } from './graphics.tsx';
import type { IconName } from './graphics.tsx';
import { Discover, useAdding } from './shared.tsx';
import { isAway } from './sharing.tsx';

export const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <>
    <dt>{label}</dt>
    <dd>{children}</dd>
  </>
);

type Trial = Exclude<Indexer, List>;
const about: Record<Trial['status'], string> = {
  verified: 'Online, and it matches what its maker signed.',
  unavailable: 'Its announcement is still up, but the source itself can’t be fetched.',
  cached: 'Whoever shared it may be offline. This Mac uses the copy it saved.',
  checking: 'Checking it.',
  invalid: 'It isn’t what its maker signed, so nothing in it was added.',
  conflict: 'Its maker signed two different versions as the same one, so neither was added.',
};
// Only what the reader might wonder about.
const states: Partial<Record<List['status'], string>> = {
  network: 'Nobody who has it answered. The app tries again when you open it.',
  integrity: 'What arrived isn’t what was shared, so the app didn’t use it.',
  format: 'The app can’t read this source. A newer version of the app might.',
  gone: 'It was taken down, so its files no longer show up.',
  broken: 'It couldn’t be opened. Reopen the app to try again.',
};
const stateOf = ({ status, local }: List) =>
  local && status === 'network' ? 'It is no longer on this device. Add it again from the same file or link.' : states[status];

function ListFacts({ list: { key, created, rights, from, directUrl, local, feed, mixed, kinds: held } }: { list: List }) {
  const mac = useApp((s) => s.mac);
  // Only a source with several kinds has anything to add to its number of files.
  const parts = mixed ? kinds.flatMap((kind, i) => (held[i] ? [countOf(held[i], kind)] : [])) : [];
  return (
    <dl>
      {parts.length > 1 && <Fact label='Holds'>{parts.join(', ')}</Fact>}
      {rights && (
        <>
          <Fact label='Copyright'>{rights.basis}</Fact>
          <Fact label='Country'>{`United States rules, works up to ${rights.publishedUpTo}. Other countries can differ.`}</Fact>
        </>
      )}
      {created && <Fact label='Made on'>{created}</Fact>}
      {from ? (
        <>
          <Fact label='Shared in'>{from.title || from.community}</Fact>
          <Fact label='Shared on'>{day(from.timestamp)}</Fact>
          <Fact label='Key of who shared it'>{from.author}</Fact>
          <Fact label='Community'>{mac ? from.community : <a href={linkTo(from.community)}>{from.community}</a>}</Fact>
          <Fact label='Comes from'>{from.at.length ? from.at.join(', ') : 'The post itself'}</Fact>
          <Fact label='Bitsocial post'>{from.post}</Fact>
          {from.sha256 && <Fact label='SHA-256'>{from.sha256}</Fact>}
        </>
      ) : (
        <Fact label='Comes from'>
          {feed?.url ?? directUrl ?? (local ? 'You added it here' : `The app itself. Its files are on ${key.includes('.') ? key : 'archive.org'}.`)}
        </Fact>
      )}
      {feed && <Fact label='Last checked'>{day(feed.at / 1000)}</Fact>}
    </dl>
  );
}
const TrialFacts = ({ indexer: i }: { indexer: Trial }) => (
  <dl>
    <Fact label='Key of who shared it'>{i.key}</Fact>
    <Fact label='Bitsocial post'>{i.post}</Fact>
    <Fact label='IPFS catalogue'>{i.cid}</Fact>
    <Fact label='Revision'>{i.revision}</Fact>
    <Fact label='Catalogue SHA-256'>{i.sha256}</Fact>
  </dl>
);

// What can be done with one source, behind one button. It closes on a choice, on Escape and on a click elsewhere.
function Menu({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return undefined;
    const away = ({ target }: Event) => {
      if (target instanceof Node && !box.current?.contains(target)) setOpen(false);
    };
    document.addEventListener('pointerdown', away);
    document.addEventListener('focusin', away);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('focusin', away);
    };
  }, [open]);
  return (
    <div
      className='menu'
      ref={box}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return;
        event.stopPropagation();
        setOpen(false);
        box.current?.querySelector('button')?.focus();
      }}
    >
      <button type='button' className='icon' aria-label={label} title='More' aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name='more' />
      </button>
      {open && (
        <div className='items' onClick={() => setOpen(false)}>
          {children}
        </div>
      )}
    </div>
  );
}
const Item = ({ icon, onClick, children }: { icon: IconName; onClick: () => void; children: ReactNode }) => (
  <button type='button' className='quiet' onClick={onClick}>
    <Icon name={icon} />
    {children}
  </button>
);

// The source that comes with the app is no exception.
function Manage({ list, at, of, onFacts, onSaid }: { list: List; at: number; of: number; onFacts: () => void; onSaid: (said: string) => void }) {
  const { key, name, on, from, local } = list;
  const save = async () => {
    onSaid('Preparing a copy…');
    const saved = await bridge.mirrorList(key).catch((): MirrorOutcome => ({ ok: false, reason: 'worker' }));
    if (saved.ok)
      onSaid(
        `Saved a copy with ${countOf(saved.count ?? list.count, holds(list))}.${saved.missingParts ? ' Some of the source hadn’t loaded yet, so it isn’t complete.' : ''}`,
      );
    else onSaid(saved.reason === 'cancelled' ? '' : 'Wait until the source has loaded, then try again.');
  };
  return (
    <div className='manage'>
      <label className='switch'>
        <input type='checkbox' role='switch' checked={on} onChange={({ target }) => void bridge.turn(key, target.checked)} aria-label={'Search ' + name} />
        {on ? 'On' : 'Off'}
      </label>
      <Menu label={'More about ' + name}>
        {at > 0 && (
          <Act className='quiet' on='move-up' value={key}>
            <Icon name='up' />
            Move up
          </Act>
        )}
        {at < of - 1 && (
          <Act className='quiet' on='move-down' value={key}>
            <Icon name='down' />
            Move down
          </Act>
        )}
        {(from || local || list.directUrl) && list.status !== 'network' && list.status !== 'gone' && (
          <Act className='quiet' on='share-collection' value={key}>
            <Icon name='upload' />
            {from ? 'Share it too' : 'Share with others'}
          </Act>
        )}
        <Item icon='download' onClick={() => void save()}>
          Download a copy
        </Item>
        {from && (
          <Item icon='copy' onClick={() => void navigator.clipboard?.writeText(linkTo(from.community)).then(() => onSaid('Link copied.'))}>
            Copy link
          </Item>
        )}
        {from && (
          <Act className='quiet' on='forum-thread' value={`${from.community}/${from.post}`}>
            <Icon name='talk' />
            Discuss it
          </Act>
        )}
        <Item icon='info' onClick={onFacts}>
          Technical details
        </Item>
        <Act className='quiet' on='ask-drop' value={key}>
          <Icon name='close' />
          Remove
        </Act>
      </Menu>
    </div>
  );
}

// The name of a source leads to its files.
const Open = ({ value, name }: { value: string; name: string }) => (
  <Act className='title' on='filter' value={value}>
    {name}
  </Act>
);
function Own({ list, selected, at, of }: { list: List; selected: boolean; at: number; of: number }) {
  const { key, name, status, available, count, ready, local, feed, from } = list;
  const [facts, setFacts] = useState(false);
  const [said, setSaid] = useState('');
  const state = stateOf(list);
  // A row says how it is only when that isn’t what everybody expects.
  const now = status === 'loading' ? `${labels.loading}, ${number(ready)} of ${number(count)}` : status === 'ready' ? '' : labels[status];
  return (
    <article className={available ? 'collection' : 'collection away'} data-key={key} data-selected={selected || undefined}>
      <Badge name={name} id={key} />
      <div>
        <h2>{available > 0 ? <Open value={key} name={name} /> : name}</h2>
        {list.about && <p>{list.about}</p>}
        <p className='statusline'>
          {available > 0 ? (
            <Act className='link' on='filter' value={key} aria-label={`See ${countOf(count, holds(list))} in ${name}`}>
              {countOf(count, holds(list))}
            </Act>
          ) : (
            <span>{countOf(count, holds(list))}</span>
          )}
          {feed && <span>Follows an RSS feed</span>}
          {local && <span>Only on this device</span>}
          {from && (
            <Act className='link' on='forum-community' value={from.community}>
              {`From ${from.title || short(from.community)}`}
            </Act>
          )}
          {now && (
            <span className='now'>
              <Dot status={status} />
              {now}
            </span>
          )}
        </p>
        {state && <p className='state'>{state}</p>}
        {isAway(list) && (
          <Act className='secondary' on='share-collection' value={key} aria-label={'Bring back ' + name}>
            Bring it back
          </Act>
        )}
        {said && (
          <p className='hint' role='status'>
            {said}
          </p>
        )}
        {facts && (
          <div className='about-it'>
            <ListFacts list={list} />
            <button type='button' className='link' onClick={() => setFacts(false)}>
              Hide technical details
            </button>
          </div>
        )}
      </div>
      <Manage list={list} at={at} of={of} onFacts={() => setFacts(true)} onSaid={setSaid} />
    </article>
  );
}
const FromTrial = ({ indexer: i, selected }: { indexer: Trial; selected: boolean }) => (
  <article className={i.available ? 'collection' : 'collection away'} data-key={i.key} data-selected={selected || undefined}>
    <Badge name={i.name} id={i.key} />
    <div>
      <h2>{i.available > 0 ? <Open value={i.key} name={i.name} /> : i.name}</h2>
      <p>{about[i.status]}</p>
      <p className='statusline'>
        {i.available > 0 ? (
          <Act className='link' on='filter' value={i.key} aria-label={`See ${plural(i.count, 'edition')} in ${i.name}`}>
            {plural(i.count, 'edition')}
          </Act>
        ) : (
          <span>{plural(i.count, 'edition')}</span>
        )}
        <span className='now'>
          <Dot status={i.status} />
          {labels[i.status]}
        </span>
      </p>
      <details className='technical'>
        <summary>Technical details</summary>
        <TrialFacts indexer={i} />
      </details>
    </div>
  </article>
);

// What others shared since the reader last looked. The app never adds one by itself.
const SHOWN = 5;
// It looks by itself every few hours, and also when somebody opens this page after a while.
const AGE = 5 * 60_000;
let looked = Date.now();
function Fresh({ library }: { library: Library }) {
  const { news } = library;
  const [all, setAll] = useState(false);
  const { adding, problem, add } = useAdding(library);
  if (!news.length) return null;
  return (
    <section className='lately fresh'>
      <header>
        <h2>New in your communities</h2>
        {news.length > 1 && (
          <button type='button' className='quiet' onClick={() => void bridge.hideNews(news.map((source) => source.key))}>
            Hide all
          </button>
        )}
      </header>
      {problem && (
        <p className='error' role='alert'>
          {problem}
        </p>
      )}
      {news.slice(0, all ? undefined : SHOWN).map((source) => {
        const { key, name, about: what, count, community, title, timestamp } = source;
        return (
          <article key={key} className='collection' data-key={key}>
            <Badge name={name} id={key} />
            <div>
              <h3>{name}</h3>
              {what && <p>{what}</p>}
              <p className='statusline'>
                <span>{plural(count, 'file')}</span>
                <Act className='link' on='forum-community' value={community}>
                  {`From ${title || short(community)}`}
                </Act>
                <span>{day(timestamp)}</span>
              </p>
            </div>
            <div className='tools'>
              <button type='button' className='secondary' disabled={!!adding} aria-label={'Add ' + name} onClick={() => void add(source)}>
                {adding === key ? 'Adding…' : 'Add'}
              </button>
              <button type='button' className='icon' aria-label={'Hide ' + name} title='Hide' onClick={() => void bridge.hideNews([key])}>
                <Icon name='close' />
              </button>
            </div>
          </article>
        );
      })}
      {!all && news.length > SHOWN && (
        <button type='button' className='quiet' onClick={() => setAll(true)}>
          {`Show all ${news.length}`}
        </button>
      )}
    </section>
  );
}

// What comes with the app and is not in use yet.
function Suggested({ library: { suggestions } }: { library: Library }) {
  if (!suggestions.length) return null;
  return (
    <section className='lately'>
      <h2>Suggested</h2>
      {suggestions.map(({ key, name, about: what, count, mixed }) => (
        <article key={key} className='collection' data-key={key}>
          <Badge name={name} id={key} />
          <div>
            <h3>{name}</h3>
            <p>{what}</p>
            <p className='statusline'>
              <span>{countOf(count, mixed ? '' : 'book')}</span>
            </p>
          </div>
          <Act className='secondary' on='add-list' value={key} aria-label={'Add ' + name}>
            Add
          </Act>
        </article>
      ))}
    </section>
  );
}
// Forum sections show up once communities have entered them.
function Sections({ library: { directories } }: { library: Library }) {
  const filled = directories.slots.filter((s) => s.candidates.length || s.nominations.length);
  if (!filled.length) return null;
  return (
    <section className='lately'>
      <h2>Community-ranked sections</h2>
      <p>People vote in the Forum for the best sources in each section.</p>
      <div className='tools'>
        {filled.map((slot) => (
          <Act key={slot.sourceId + slot.code} className='secondary' on='forum-section' value={slot.code}>
            {topicName(slot.title)}
          </Act>
        ))}
      </div>
    </section>
  );
}

// For somebody who wonders what all this is. It stays closed until they ask.
const HowItWorks = ({ mac }: { mac: boolean }) => (
  <section className='explained' id='how-sources-work' aria-label='How sources work'>
    <h2>What is a source?</h2>
    <p>
      A list of files that somebody put together, such as old comics or recorded lectures. It says what there is and where to get it, but holds no files itself. Your
      searches go through all the sources you have turned on.
    </p>
    <h2>Where do I find them?</h2>
    <ul>
      <li>
        <b>In communities.</b> A community is a place that somebody runs, where people share sources, vote for them and write about them. One community can have many
        sources.{' '}
        <Act className='link' on='discover'>
          Discover
        </Act>{' '}
        shows what they share.
      </li>
      <li>
        <b>On sites with an RSS feed.</b> Many torrent sites have one. Paste its link, and new files are added as the site lists them.
        {mac ? '' : ' Most of these sites only let the Mac app read their feed.'}
      </li>
      <li>
        <b>Anywhere else.</b> A website, a magnet link, a torrent file, or {mac ? 'a folder of your own files' : 'a list of your own'}.
      </li>
    </ul>
    <h2>Where do the files come from?</h2>
    <p>
      From the people who share them, and from sites such as archive.org. When nobody shares a file any more, it still shows up in your searches, but you can’t get it.
    </p>
    <h2>Who can see my sources?</h2>
    <p>Nobody, until you choose “Share with others” in the menu of one. That posts it in a community under your name.</p>
  </section>
);

export function Sources({ shown: { library, selection } }: { shown: Shown }) {
  const mac = useApp((s) => s.mac);
  const discover = useApp((s) => s.discover);
  const [explained, setExplained] = useState(false);
  const feeds = library.lists.some((l) => l.feed);
  useEffect(() => {
    if (Date.now() - looked < AGE) return;
    looked = Date.now();
    void bridge.listen().catch(() => {});
  }, []);
  return (
    <div className='page collections-page'>
      <header>
        <h1>Sources</h1>
        <p>
          {discover
            ? 'What people share in the communities of the Forum. Vote for the good ones, and say so when something is wrong with one.'
            : library.indexes.length
              ? 'Everything you search comes from one of these signed sources. Add more from anywhere.'
              : 'Add a source to have something to search.'}
        </p>
        <div className='tools'>
          <Act className='primary' on='add-collection'>
            <Icon name='plus' />
            Add a source
          </Act>
          <Act className='secondary' on='forum-section' value='sources'>
            <Icon name='talk' />
            Browse /sources/ in Forum
          </Act>
          {!discover && (library.rooms.length > 0 || feeds) && (
            <Act className='quiet' on='check-lists'>
              <Icon name='refresh' />
              {library.rooms.length ? 'Check for new sources' : 'Check for new files'}
            </Act>
          )}
          <button
            type='button'
            className='quiet'
            aria-expanded={explained}
            aria-controls={explained ? 'how-sources-work' : undefined}
            onClick={() => setExplained(!explained)}
          >
            <Icon name='info' />
            How it works
          </button>
        </div>
        {explained && <HowItWorks mac={mac} />}
      </header>
      <nav className='forum-tabs' aria-label='Sources'>
        <Act className='forum-tab' on='route' value='sources' aria-current={discover ? undefined : 'page'}>
          Your sources
        </Act>
        <Act className='forum-tab' on='discover' aria-current={discover ? 'page' : undefined}>
          Discover
        </Act>
      </nav>
      {discover ? <Discover library={library} /> : <Mine library={library} selection={selection} mac={mac} />}
    </div>
  );
}
function Mine({ library, selection, mac }: { library: Library; selection: string; mac: boolean }) {
  const { lists } = library;
  return (
    <>
      <Fresh library={library} />
      {library.indexes.map((i) =>
        isList(i) ? (
          <Own key={i.key} list={i} selected={i.key === selection} at={lists.findIndex((l) => l.key === i.key)} of={lists.length} />
        ) : (
          <FromTrial key={i.key} indexer={i} selected={i.key === selection} />
        ),
      )}
      <Suggested library={library} />
      <Sections library={library} />
      {mac && library.trial === 'idle' && (
        <section className='lately'>
          <h2>See how it survives</h2>
          <p>Three sources start on this Mac, and the first one goes offline. You can still find and get its files.</p>
          <Act className='secondary' on='connect'>
            Try it
          </Act>
        </section>
      )}
    </>
  );
}
