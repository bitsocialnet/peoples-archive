// Dialogs about the reader's collections: adding one, removing one, and whom the app asks for them.
import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { endings, formatsOf, isKind, kinds, validBook } from '../../catalogue/format.ts';
import type { Book, Kind } from '../../catalogue/format.ts';
import { title as cleanTitle } from '../../catalogue/text.ts';
import { isKey, isName } from '../../indexers/address.ts';
import { verdicts } from '../../indexers/fit.ts';
import type { Fit } from '../../indexers/fit.ts';
import { booksInFile } from '../../indexers/source.ts';
import type { Found, Opened } from '../../indexers/source.ts';
import type { Looked } from '../bridge.ts';
import { communityAt } from '../lib/address.ts';
import { trackArchiveAction } from '../lib/analytics/index.ts';
import { day, plural, short } from '../lib/format.ts';
import { count as countOf, kindNames, nounOf, sameKind, titled } from '../lib/kinds.ts';
import { holds } from '../lib/library.ts';
import type { Library, List } from '../lib/library.ts';
import { defaults, isNode, isRouter, isTracker } from '../lib/network.ts';
import type { Connections } from '../lib/network.ts';
import { bridge, finish, useApp, useFinished } from '../store.ts';
import { Act } from './act.tsx';
import { Badge, Icon } from './graphics.tsx';

const SAMPLE = 4;
type Offered = Exclude<Looked, { reason: string }>;
// What the reader is about to add. A community has collections to choose from.
type Pending = Exclude<Opened, { kind: 'error' }> | { kind: 'community'; found: Offered };
type Added = { key: string; name: string; count: number; torrent?: string; missed?: string[] };

const problems: Record<
  Extract<Looked, { reason: string }>['reason'] | Extract<Opened, { reason: string }>['reason'] | 'full' | 'gone' | 'disk' | 'integrity' | 'network' | 'file' | 'files',
  string
> = {
  address: 'That isn’t a web link or a community address. A link looks like example.org/source.',
  name: 'The servers that look up .bso names didn’t agree. Try again in a moment.',
  unknown: 'No community has that name.',
  timeout: 'This community didn’t answer. The person who runs it may be offline, so try again later.',
  worker: 'The app couldn’t connect. Check your internet connection and try again.',
  files: 'The app couldn’t open those. It has to read the files and, for a folder, save a small file next to it.',
  magnet: 'The app can’t read that magnet link. Get the .torrent file instead, and choose it here.',
  nobody: 'Nobody who has those files answered. Try again later, or get the .torrent file and choose it here.',
  feed: 'The app couldn’t open any torrent in that feed. Its site may only let its members have them, or nobody is sharing them now. Try again later.',
  blocked: 'That site can’t be read from here. It may be down, or not let apps read it. Open the link yourself, save the file, then choose it here.',
  missing: 'There is nothing at that link.',
  empty: 'Nothing was found there that the app can open. It can be a source, an RSS feed of torrents, a .torrent file, or a link to one file.',
  size: 'That list is too large to read here.',
  full: 'You have 64 sources, which is the most the app can hold. Remove one first.',
  gone: 'That source isn’t here any more. Choose another one, or start a new one.',
  disk: 'There was no room to save it. Free some space and try again.',
  integrity: 'What arrived isn’t what the link promised, so nothing was added.',
  network: 'That site stopped answering. Check your internet connection and try again.',
  file: 'Nothing was found in that. It can be a .torrent file, or a list such as OPDS, CSV or JSON.',
};
const Problem = ({ children }: { children: ReactNode }) => (
  <p className='error' role='alert'>
    {children}
  </p>
);
// A community, from its address or from a link to it. Anything else is for `bridge.open`.
function communityIn(typed: string): string {
  const linked = typed.includes('#') ? communityAt(typed.slice(typed.indexOf('#'))) : '';
  return linked || (isKey(typed) || isName(typed.toLowerCase()) ? typed : '');
}

function Rules({ rules }: Pick<Fit, 'rules'>) {
  if (!rules.length) return null;
  return (
    <details>
      <summary>Its rules</summary>
      <ol>
        {rules.map((rule, i) => (
          <li key={i}>{rule}</li>
        ))}
      </ol>
    </details>
  );
}
function Offers({ found, library, onAdded }: { found: Offered; library: Library; onAdded: (added: Added) => void }) {
  const add = async ({ key, name, count }: Offered['lists'][number]) => {
    if (await bridge.add(key)) {
      trackArchiveAction('source_added', { origin: 'community' });
      onAdded({ key, name, count });
    }
  };
  return (
    <section className='offers'>
      <h3>{`Shared in ${found.title || short(found.key)}`}</h3>
      {!found.lists.length && <p>Nobody has shared a source here yet.</p>}
      <ul>
        {found.lists.map((offer) => (
          <li key={offer.key}>
            <Badge name={offer.name} id={offer.key} />
            <div>
              <h4>{offer.name}</h4>
              {offer.about && <p>{offer.about}</p>}
              <p className='hint'>{`${plural(offer.count, 'file')} · ${day(offer.timestamp)}`}</p>
            </div>
            {library.lists.some((l) => l.key === offer.key) ? (
              <span className='added'>
                <Icon name='check' />
                Added
              </span>
            ) : (
              <button type='button' className='secondary' aria-label={'Add ' + offer.name} onClick={() => void add(offer)}>
                Add
              </button>
            )}
          </li>
        ))}
      </ul>
      {found.lists.length > 0 && (
        <details className='technical'>
          <summary>Check who shared these</summary>
          <p className='hint'>Anyone can share a source. Each person has one key, so compare it with the one they gave you.</p>
          <dl>{found.lists.map(({ key, name, author }) => [<dt key={key}>{name}</dt>, <dd key={key + '-by'}>{author}</dd>])}</dl>
        </details>
      )}
    </section>
  );
}

const Sample = ({ books, skipped }: Pick<Found, 'books' | 'skipped'>) => (
  <div className='sample'>
    <ul>
      {books.slice(0, SAMPLE).map((b) => (
        <li key={b.id}>
          <b>{b.title}</b>
          {[b.author, b.year || ''].filter(Boolean).map((part) => ' · ' + part)}
        </li>
      ))}
    </ul>
    {(books.length > SAMPLE || skipped > 0) && (
      <p className='hint'>
        {[
          books.length > SAMPLE && `and ${plural(books.length - SAMPLE, 'more ' + nounOf(sameKind(books)))}`,
          skipped > 0 && `${skipped} left out, because the app can’t open them`,
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
    )}
  </div>
);
// “my-old_books” reads better as “My old books”.
const asName = (file: string) => {
  const name = file.replace(/[-_\s]+/g, ' ').trim();
  return name.charAt(0).toUpperCase() + name.slice(1);
};
const slugOf = (text: string, otherwise = 'file') =>
  text
    .normalize('NFD')
    .toLowerCase()
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 40)
    .replace(/^-|-$/g, '') || otherwise;
// The same link always becomes the same entry, whatever title it is given.
const mark = (url: string) => [...url].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7).toString(36);
function bookAt({ url, format, name }: Extract<Opened, { kind: 'file' }>, typed: (field: string) => string): Book | undefined {
  const title = cleanTitle(typed('title'));
  const slug = slugOf(title);
  const year = Number(typed('year'));
  const kind = typed('kind');
  const book: Book = {
    id: `oa:${slugOf(name, 'book')}-${mark(url)}`,
    title,
    author: typed('author').slice(0, 200),
    volume: '',
    year: year >= 1450 && year <= 2099 ? year : 0,
    language: '',
    btih: '',
    formats: [format],
    files: [{ format, path: `oa/${slug}${endings[format]}`, bytes: 0, url }],
    ...(isKind(kind) && kind !== 'book' && { kind }),
  };
  return validBook(book) ? book : undefined;
}

// What was found, and the one or two things to say about it before it is added.
type FoundProps = { found: Exclude<Pending, { kind: 'community' }>; library: Library; onAdded: (added: Added) => void };
function Confirm({ found, library, onAdded }: FoundProps) {
  const feed = found.kind === 'books' ? found.feed : undefined;
  // What comes from a feed stays together, so that the app can keep it up to date.
  const own = feed ? [] : library.lists.filter((l) => l.local && !l.feed && l.status !== 'network');
  const parts = found.kind === 'collection' ? found.collection.shards : [];
  const [into, setInto] = useState(found.kind === 'file' ? (own[0]?.key ?? '') : '');
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set(parts.map((s) => s.folder)));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<keyof typeof problems | ''>('');

  const add = async (typed: (field: string) => string): Promise<Added | keyof typeof problems> => {
    if (found.kind === 'manifest') {
      const added = await bridge.addDirectShard(found.baseUrl, found.sha256);
      return added.ok ? { key: added.key, name: found.name, count: found.count } : added.reason;
    }
    if (found.kind === 'collection') {
      const chosen = parts.filter((s) => picked.has(s.folder));
      let first = '';
      let books = 0;
      let reason: keyof typeof problems = 'worker';
      const missed: string[] = [];
      for (const { folder, sha256, name, count: size } of chosen) {
        const added = await bridge.addDirectShard(found.baseUrl + folder, sha256);
        if (added.ok) {
          first ||= added.key;
          books += size;
        } else {
          reason = added.reason;
          missed.push(name);
        }
      }
      return first ? { key: first, name: found.collection.name, count: books, missed } : reason;
    }
    const book = found.kind === 'file' ? bookAt(found, typed) : undefined;
    const books = found.kind === 'books' ? found.books : book ? [book] : [];
    const name = typed('name');
    const added = await bridge.addBooks({ name, about: '', books, ...(into && { into }), ...(feed && { feed }) });
    const torrent = found.kind === 'books' ? found.torrent : undefined;
    return added.ok ? { key: added.key, name: own.find((l) => l.key === into)?.name ?? name, count: books.length, torrent } : added.reason;
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setProblem('');
    const result = await add((field) => String(fields.get(field) ?? '').trim()).catch(() => 'worker' as const);
    setBusy(false);
    if (typeof result === 'object') {
      const origin = found.kind === 'manifest' || found.kind === 'collection' ? 'direct' : found.kind === 'file' || feed ? 'url' : 'file';
      trackArchiveAction('source_added', { origin });
      onAdded(result);
    } else setProblem(result === 'empty' ? 'file' : result);
  };
  const toggle = (folder: string) =>
    setPicked((now) => {
      const next = new Set(now);
      if (!next.delete(folder)) next.add(folder);
      return next;
    });
  const makesOne = found.kind === 'books' || found.kind === 'file';
  // Several kinds can come in one format. A PDF is a book or a paper, and only the person adding it knows which.
  const could = found.kind === 'file' ? kinds.filter((k) => formatsOf[k].includes(found.format)) : [];
  const [asKind, setAsKind] = useState<Kind>(could[0] ?? 'book');
  const kind = found.kind === 'books' ? sameKind(found.books) : found.kind === 'file' ? asKind : '';
  const count =
    found.kind === 'books'
      ? found.books.length
      : found.kind === 'manifest'
        ? found.count
        : found.kind === 'collection'
          ? parts.reduce((n, s) => n + (picked.has(s.folder) ? s.count : 0), 0)
          : 1;
  return (
    <form className='found' onSubmit={(event) => void submit(event)}>
      <h3>{found.kind === 'collection' ? found.collection.name : found.kind === 'manifest' ? found.name : found.kind === 'file' ? 'One file' : countOf(count, kind)}</h3>
      {found.kind === 'manifest' && found.about && <p>{found.about}</p>}
      {found.kind === 'collection' && found.collection.about && <p>{found.collection.about}</p>}
      {found.kind === 'books' && <Sample {...found} />}
      {found.kind === 'collection' && parts.length > 1 && (
        <ul className='choices'>
          {parts.map(({ folder, name, count: books }) => (
            <li key={folder}>
              <label>
                <input type='checkbox' checked={picked.has(folder)} onChange={() => toggle(folder)} />
                <span>{name}</span>
                <small>{plural(books, 'file')}</small>
              </label>
            </li>
          ))}
        </ul>
      )}
      {found.kind === 'file' && (
        <>
          <label className='field'>
            Title
            <input name='title' required maxLength={200} defaultValue={found.name} autoComplete='off' />
          </label>
          {could.length > 1 ? (
            <label className='field'>
              Kind
              <select name='kind' value={asKind} onChange={({ target }) => setAsKind(could.find((k) => k === target.value) ?? 'book')}>
                {could.map((k) => (
                  <option key={k} value={k}>
                    {titled(k)}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <input type='hidden' name='kind' value={asKind} />
          )}
          <div className='row-fields'>
            <label className='field'>
              {kindNames[asKind].by}
              <input name='author' maxLength={200} autoComplete='off' />
            </label>
            <label className='field'>
              Year
              <input name='year' inputMode='numeric' maxLength={4} pattern='1[4-9]\d\d|20\d\d' title='A year such as 1851' autoComplete='off' />
            </label>
          </div>
        </>
      )}
      {makesOne && own.length > 0 && (
        <label className='field'>
          Put {count === 1 ? 'it' : 'them'} in
          <select value={into} onChange={({ target }) => setInto(target.value)}>
            {own.map(({ key, name }) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
            <option value=''>A new source</option>
          </select>
        </label>
      )}
      {makesOne && !into && (
        <label className='field'>
          Name of the source
          <input name='name' required maxLength={60} defaultValue={found.kind === 'file' ? 'My files' : asName(found.name)} autoComplete='off' />
        </label>
      )}
      <button className='primary' disabled={busy || !count}>
        {busy ? 'Adding…' : `Add ${countOf(count, kind)}`}
      </button>
      {feed && (
        <p className='hint'>
          {found.kind === 'books' && found.waiting ? `The app hasn’t been able to open ${plural(found.waiting, 'more torrent')} in this feed yet. It keeps trying. ` : ''}
          New files in the feed are added by themselves while the app is open.
        </p>
      )}
      {makesOne && <p className='hint'>It stays on this device. Nobody else sees it unless you share it.</p>}
      {problem && <Problem>{problems[problem]}</Problem>}
    </form>
  );
}

const Done = ({ added: { key, name, count, torrent, missed }, isLocal }: { added: Added; isLocal: boolean }) => (
  <div className='found' role='status'>
    <h3>
      <Icon name='check' />
      {name} is added
    </h3>
    <p>{`${plural(count, 'file')} ${count === 1 ? 'is' : 'are'} now part of your search.`}</p>
    {!!missed?.length && <p className='error'>{`Not added: ${missed.join(', ')}. Add the link again to try once more.`}</p>}
    {torrent && (
      <p>
        To let others get {count === 1 ? 'it' : 'them'}, open “{torrent}” in a BitTorrent app and keep it running. The file is next to your folder.
      </p>
    )}
    <div className='tools'>
      <Act className='primary' on='open-collection' value={key}>
        See what’s in it
      </Act>
      {isLocal && (
        <Act className='secondary' on='share-collection' value={key}>
          Share it with others
        </Act>
      )}
    </div>
  </div>
);

export function AddCollection({ address, library }: { address: string; library: Library }) {
  const mac = useApp((s) => s.mac);
  const [pending, setPending] = useState<Pending>();
  const [added, setAdded] = useState<Added>();
  const [problem, setProblem] = useState<keyof typeof problems | ''>('');
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!busy) return undefined;
    const timer = setTimeout(() => setSlow(true), 4000);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [busy]);
  const files = useRef<HTMLInputElement>(null);
  const suggested = added ? [] : library.suggestions;
  useFinished({ kind: 'add-collection', address }, !!added);

  const work = async (find: () => Promise<Pending | { reason: keyof typeof problems } | undefined>) => {
    setBusy(true);
    setProblem('');
    setPending(undefined);
    setAdded(undefined);
    const result = await find().catch(() => ({ reason: 'worker' as const }));
    setBusy(false);
    if (result && 'reason' in result) setProblem(result.reason);
    else setPending(result);
  };
  const look = (typed: string) =>
    work(async () => {
      const community = communityIn(typed);
      setAsking(/^magnet:/i.test(typed));
      if (!community) return bridge.open(typed);
      const found = await bridge.look(community);
      return 'reason' in found ? found : { kind: 'community', found };
    });
  // Several files become one collection, named after the first.
  const together = (found: Found[]): Pending | { reason: 'file' } => {
    const books = [...new Map(found.flatMap((f) => f.books).map((b) => [b.id, b])).values()];
    return books.length
      ? {
          kind: 'books',
          books,
          skipped: found.reduce((n, f) => n + f.skipped, 0),
          name: found.find((f) => f.books.length)?.name || 'My files',
          torrent: found[0].torrent,
        }
      : { reason: 'file' };
  };
  const pickHere = (chosen: File[]) =>
    work(async () => together(await Promise.all(chosen.map(async (file) => booksInFile(file.name, new Uint8Array(await file.arrayBuffer()))))));
  const pickOnMac = (kind: 'folder' | 'files') =>
    work(async () => {
      const found = await bridge.desktop?.pickBooks(kind).catch(() => ({ reason: 'files' as const }));
      if (!found) return undefined;
      return 'reason' in found ? found : together([found]);
    });

  return (
    <>
      {suggested.length > 0 && !pending && (
        <ul className='suggested'>
          {suggested.map(({ key, name, about, count, mixed }) => (
            <li key={key}>
              <Badge name={name} id={key} />
              <div>
                <h3>{name}</h3>
                <p>{about}</p>
                <p className='hint'>{countOf(count, mixed ? '' : 'book')}</p>
              </div>
              <button
                type='button'
                className='secondary'
                aria-label={'Add ' + name}
                onClick={() =>
                  void bridge.add(key).then((done) => {
                    if (done) {
                      trackArchiveAction('source_added', { origin: 'suggested' });
                      setAdded({ key, name, count });
                    } else setProblem('full');
                  })
                }
              >
                Add
              </button>
            </li>
          ))}
        </ul>
      )}
      {added && <Done added={added} isLocal={library.lists.some((l) => l.key === added.key && !!l.local)} />}
      {!added && (
        <form
          className='look'
          onSubmit={(event) => {
            event.preventDefault();
            void look(String(new FormData(event.currentTarget).get('address') ?? '').trim());
          }}
        >
          <label>
            {suggested.length ? 'Or paste a link' : 'A link'}
            <input
              name='address'
              id='source-link'
              required
              spellCheck={false}
              autoCapitalize='none'
              autoComplete='off'
              maxLength={8000}
              placeholder='A website, an RSS feed, a magnet link, or a community'
              defaultValue={address}
            />
          </label>
          <button className={pending ? 'secondary' : 'primary'} disabled={busy}>
            {busy ? 'Looking…' : 'Look'}
          </button>
        </form>
      )}
      {!added && !pending && (
        <div className='tools pickers'>
          {mac ? (
            <>
              <button type='button' className='quiet' disabled={busy} onClick={() => void pickOnMac('files')}>
                <Icon name='upload' />
                Choose a file
              </button>
              <button type='button' className='quiet' disabled={busy} onClick={() => void pickOnMac('folder')}>
                <Icon name='folder' />
                Choose a folder
              </button>
            </>
          ) : (
            <button type='button' className='quiet' disabled={busy} onClick={() => files.current?.click()}>
              <Icon name='upload' />
              Choose a file
            </button>
          )}
          <input
            ref={files}
            type='file'
            multiple
            hidden
            aria-label='A list or a torrent file'
            accept='.torrent,.json,.ndjson,.jsonl,.xml,.atom,.opds,.csv,.tsv,.txt'
            onChange={({ target }) => {
              const chosen = [...(target.files ?? [])];
              target.value = '';
              if (chosen.length) void pickHere(chosen);
            }}
          />
        </div>
      )}
      {busy && <progress aria-label='Looking' />}
      {busy && asking && (
        <p className='hint' role='status'>
          {`Asking the people who share it which files are in it. This can take a minute.${mac ? '' : ' A browser reaches fewer of them than the Mac app.'}`}
        </p>
      )}
      {busy && slow && !asking && (
        <p className='hint' role='status'>
          Still looking. An RSS feed can take a minute, because the app opens every torrent in it.
        </p>
      )}
      {problem && <Problem>{problems[problem] + (problem === 'blocked' && !mac ? ' For most RSS feeds you need the Mac app.' : '')}</Problem>}
      {!added && pending?.kind === 'community' && <Offers found={pending.found} library={library} onAdded={setAdded} />}
      {!added && pending && pending.kind !== 'community' && <Confirm found={pending} library={library} onAdded={setAdded} />}
      {!added && !pending && (
        <p className='hint'>You don’t need an account. Whoever runs that site or community can see your IP address. You are responsible for what you add.</p>
      )}
    </>
  );
}

// A community to read and write in.
export function AddCommunity({ library }: { library: Library }) {
  const [found, setFound] = useState<Looked | 'looking'>();
  const look = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const typed = String(new FormData(event.currentTarget).get('address') ?? '').trim();
    setFound('looking');
    setFound(await bridge.look(communityIn(typed) || typed).catch((): Looked => ({ reason: 'worker' })));
  };
  const joined = typeof found === 'object' && 'key' in found && library.rooms.some((room) => room.key === found.key);
  useFinished({ kind: 'add-community' }, joined);
  return (
    <>
      <p>People write about files in communities that they run themselves. Paste the address of one that somebody gave you.</p>
      <form className='look' onSubmit={(event) => void look(event)}>
        <label>
          Community address
          <input name='address' id='community-address' required spellCheck={false} autoCapitalize='none' autoComplete='off' maxLength={300} placeholder='name.bso' />
        </label>
        <button className={typeof found === 'object' && 'key' in found ? 'secondary' : 'primary'} disabled={found === 'looking'}>
          {found === 'looking' ? 'Looking…' : 'Look'}
        </button>
      </form>
      {found === 'looking' && <progress aria-label='Looking' />}
      {typeof found === 'object' && 'reason' in found && (
        <Problem>{found.reason === 'address' ? 'That isn’t a community address. It ends in .bso, or starts with 12D3KooW.' : problems[found.reason]}</Problem>
      )}
      {typeof found === 'object' && 'key' in found && (
        <section className='found'>
          <h3>{found.title || short(found.key)}</h3>
          <p>{found.messages ? `${plural(found.messages, 'message')} about files.` : 'No messages about files yet.'}</p>
          {found.fit.kind === 'other' && <p className='hint'>{`${verdicts.other}. ${found.fit.why}`}</p>}
          <Rules rules={found.fit.rules} />
          {joined ? (
            <p className='added'>
              <Icon name='check' />
              Added. Its discussions show up in the Forum and on file pages.
            </p>
          ) : (
            <Act className='primary' on='join' value={found.key}>
              Read and write here
            </Act>
          )}
          {found.lists.length > 0 && (
            <Act className='secondary' on='add-collection' value={found.key}>
              {`See ${plural(found.lists.length, 'source')} shared here`}
            </Act>
          )}
        </section>
      )}
      <p className='hint'>You don’t need an account to read. The computers that answer can see your IP address and which community you asked for.</p>
    </>
  );
}

export const DropList = ({ list }: { list: List }) => (
  <>
    <p>
      <b>{list.name}</b> and its {countOf(list.count, holds(list))} will no longer show up in your searches. Files you have saved stay.{' '}
      {list.local
        ? list.feed
          ? 'You can add the feed again, but it may only have its newest files.'
          : 'Nobody else has this source, so it is gone unless you add the same files again.'
        : list.from
          ? 'You can add it again for as long as somebody shares it.'
          : 'You can add it again at any time.'}
    </p>
    <Act className='primary' on='drop-list' value={list.key}>
      Remove source
    </Act>
  </>
);

const lines = (text: string) => [...new Set(text.split(/\s+/).filter(Boolean))];
function ConnectionForm({ now }: { now: Connections }) {
  const [text, setText] = useState({ routers: now.routers.join('\n'), trackers: now.trackers.join('\n'), node: now.node });
  const next = { routers: lines(text.routers), trackers: lines(text.trackers), node: text.node.trim() };
  const wrong = [...next.routers.filter((v) => !isRouter(v)), ...next.trackers.filter((v) => !isTracker(v)), ...(isNode(next.node) ? [] : [next.node])];
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!wrong.length && (await bridge.setConnections(next))) finish({ kind: 'connections' });
  };
  const field = (name: 'routers' | 'trackers') => ({
    name,
    rows: Math.min(6, 1 + Math.max(2, lines(text[name]).length)),
    spellCheck: false,
    value: text[name],
    onChange: ({ target }: { target: HTMLTextAreaElement }) => setText({ ...text, [name]: target.value }),
  });
  return (
    <form className='connections' onSubmit={(event) => void save(event)}>
      <label>
        Servers that find communities, one per line
        <textarea {...field('routers')} />
      </label>
      <p className='hint'>
        Also called routers. They see your IP address and which community you asked for. Any one is enough. The Bitsocial project runs routing.lol, pleb.bot and
        routerofbitsocial.xyz. People outside it run the last two.
      </p>
      <label>
        Servers that introduce people to each other, one per line
        <textarea {...field('trackers')} />
      </label>
      <p className='hint'>
        Also called trackers. They see your IP address and which book you get or share. The OpenWebTorrent project runs the first. The second is a free public one that
        doesn’t say who runs it. Without any, books only come from archive.org.
      </p>
      <label>
        Your own Bitsocial node, if you run one
        <input
          name='node'
          type='password'
          autoComplete='off'
          placeholder='ws://localhost:9138/…'
          value={text.node}
          onChange={({ target }) => setText({ ...text, node: target.value })}
        />
      </label>
      <p className='hint'>
        The app then asks only your node, and none of the servers above that find communities. It can also keep your profile online.{' '}
        <Act className='link' on='own-node'>
          How to run one
        </Act>
      </p>
      {wrong.length > 0 && (
        <p className='error' role='alert'>
          {`Check this address: ${wrong[0]}`}
        </p>
      )}
      <div className='tools'>
        <button className='primary' disabled={wrong.length > 0}>
          Save
        </button>
        <button type='button' className='quiet' onClick={() => setText({ routers: defaults.routers.join('\n'), trackers: defaults.trackers.join('\n'), node: '' })}>
          Use the defaults
        </button>
      </div>
    </form>
  );
}
export function ConnectionSettings() {
  const [now, setNow] = useState<Connections>();
  useEffect(() => {
    void bridge.connections().then(setNow);
  }, []);
  return now ? <ConnectionForm now={now} /> : null;
}
