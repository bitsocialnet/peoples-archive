// Dialogs about the reader's lists: adding one, removing one, and whom the app asks for them.
import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { verdicts } from '../../indexers/fit.ts';
import type { Fit } from '../../indexers/fit.ts';
import type { Looked } from '../bridge.ts';
import { day, plural, short } from '../lib/format.ts';
import type { Library, List } from '../lib/library.ts';
import { defaults, isNode, isRouter, isTracker } from '../lib/network.ts';
import type { Connections } from '../lib/network.ts';
import { bridge, commit } from '../store.ts';
import { Act } from './act.tsx';
import { Icon, Mark } from './graphics.tsx';

const problems: Record<Extract<Looked, { reason: string }>['reason'], string> = {
  address: 'That isn’t a community address. It starts with 12D3KooW, or ends in .bso.',
  name: 'The servers that look up .bso names didn’t agree. Try again, or use the address that starts with 12D3KooW.',
  unknown: 'No community has that name.',
  timeout: 'This community didn’t answer. The person who runs it may be offline, so try again later.',
  worker: 'The app couldn’t connect to Bitsocial. Check your internet connection and try again.',
};

function Fits({ fit: { kind, why, notes, rules } }: { fit: Fit }) {
  return (
    <div className='fit' data-kind={kind}>
      <p>
        <strong>{verdicts[kind]}.</strong> {why}
      </p>
      {notes.length > 0 && (
        <ul>
          {notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
      {rules.length > 0 && (
        <details>
          <summary>Its rules</summary>
          <ol>
            {rules.map((rule, i) => (
              <li key={i}>{rule}</li>
            ))}
          </ol>
        </details>
      )}
    </div>
  );
}

function Offers({ found, talk, library }: { found: Exclude<Looked, { reason: string }>; talk?: boolean; library: Library }) {
  const joined = library.rooms.some((room) => room.key === found.key);
  return (
    <section className='offers'>
      <h3>{found.title || short(found.key)}</h3>
      <Fits fit={found.fit} />
      <div className='join'>
        <p className='hint'>{found.messages ? `${plural(found.messages, 'message')} about books.` : 'No messages about books yet.'}</p>
        {joined ? (
          <span className='added'>
            <Icon name='check' />
            Shown on book pages
          </span>
        ) : (
          <Act className={talk ? 'primary' : 'secondary'} on='join' value={found.key}>
            Read and write here
          </Act>
        )}
      </div>
      {!found.lists.length && !talk && <p>Nobody has posted a book list here yet.</p>}
      <ul>
        {found.lists.map(({ key, name, about, count, author, timestamp }) => {
          const added = library.lists.find((l) => l.key === key);
          return (
            <li key={key}>
              <Mark />
              <div>
                <h4>{name}</h4>
                {about && <p>{about}</p>}
                <p className='hint'>
                  {`${plural(count, 'book')}, posted ${day(timestamp)} by `}
                  <code title={author}>{short(author)}</code>
                </p>
              </div>
              {added ? (
                <span className='added'>
                  <Icon name='check' />
                  Added
                </span>
              ) : (
                <Act className='secondary' on='add-list' value={key} aria-label={'Add ' + name}>
                  Add
                </Act>
              )}
            </li>
          );
        })}
      </ul>
      {found.lists.length > 0 && <p className='hint'>Anyone can post a list. Compare the key with the one that its publisher gave you.</p>}
    </section>
  );
}
export function AddIndexer({ address, talk, library }: { address: string; talk?: boolean; library: Library }) {
  const [found, setFound] = useState<Looked | 'looking' | undefined>();
  const look = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const typed = String(new FormData(event.currentTarget).get('address') ?? '').trim();
    setFound('looking');
    setFound(await bridge.look(typed).catch((): Looked => ({ reason: 'worker' })));
  };
  const busy = found === 'looking';
  return (
    <>
      <p>
        {talk
          ? 'Readers write about books in Bitsocial communities. Enter the address of one that somebody gave you.'
          : 'People post book lists in Bitsocial communities. Enter a community’s address to see its lists.'}
      </p>
      <form className='look' onSubmit={(event) => void look(event)}>
        <label>
          Community address
          <input
            name='address'
            id='community'
            required
            spellCheck={false}
            autoCapitalize='none'
            autoComplete='off'
            maxLength={120}
            placeholder='12D3KooW… or name.bso'
            defaultValue={address}
          />
        </label>
        <button className='primary' disabled={busy}>
          {busy ? 'Looking…' : talk ? 'Look' : 'Look for lists'}
        </button>
      </form>
      {busy && <progress aria-label='Looking' />}
      {typeof found === 'object' &&
        ('reason' in found ? (
          <p className='error' role='alert'>
            {problems[found.reason]}
          </p>
        ) : (
          <Offers found={found} talk={talk} library={library} />
        ))}
      <p className='hint'>
        You don’t need an account. The servers and computers that answer can see your IP address and which community you asked for.{' '}
        <Act className='link' on='connections'>
          Change connections
        </Act>
      </p>
    </>
  );
}

export const DropList = ({ list }: { list: List }) => (
  <>
    <p>
      <b>{list.name}</b> and its {plural(list.count, 'book')} will no longer show up in your searches. Books you have saved stay.{' '}
      {list.from ? 'You can add it again while its post is up.' : 'It comes with the app, so you can put it back at any time.'}
    </p>
    <Act className='primary' on='drop-list' value={list.key}>
      Remove indexer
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
    if (!wrong.length && (await bridge.setConnections(next))) commit({ dialog: null });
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
        Routers, one per line
        <textarea {...field('routers')} />
      </label>
      <p className='hint'>
        They tell the app who has a community, and see your IP address and which community you asked for. Any one is enough. The Bitsocial project runs routing.lol,
        pleb.bot and routerofbitsocial.xyz. People outside it run the last two.
      </p>
      <label>
        Trackers, one per line
        <textarea {...field('trackers')} />
      </label>
      <p className='hint'>
        They introduce readers to each other, and see your IP address and which book you get or share. The OpenWebTorrent project runs the first. The second is a free
        public one that doesn’t say who runs it. Without any, books only come from archive.org.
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
      <p className='hint'>The app then asks only your node, and none of the routers.</p>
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
