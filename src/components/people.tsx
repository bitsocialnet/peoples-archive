// The reader's own profile, and other people's. Only the Mac app can host one or
// keep copies. The web app can look at any.
import { useEffect, useState } from 'react';
import type { ReactNode, SyntheticEvent } from 'react';
import { MAX_ABOUT, MAX_NAME, MAX_NOTE } from '../../profiles/profile.ts';
import type { Note, Profile } from '../../profiles/profile.ts';
import type { About, Option, People as Asking, PeopleInfo, Seen, Usage } from '../bridge.ts';
import { linkToPerson, personAt } from '../lib/address.ts';
import { bytes, day, lastSeen, plural, short } from '../lib/format.ts';
import type { Connections } from '../lib/network.ts';
import { app, bridge, commit, useApp } from '../store.ts';
import { Act } from './act.tsx';
import { Mark } from './graphics.tsx';
import { Fact } from './indexers.tsx';

const SHOWN = 3;
const asking = (): Asking => {
  if (!bridge.desktop) throw Error('Only the Mac app can do this');
  return bridge.desktop.people;
};
// One thing at a time, and a word when it didn’t work.
function useWork(): { busy: boolean; failed: boolean; run: (work: () => Promise<boolean>) => Promise<boolean> } {
  const [state, setState] = useState<'' | 'busy' | 'failed'>('');
  return {
    busy: state === 'busy',
    failed: state === 'failed',
    run: async (work) => {
      setState('busy');
      const done = await work().catch(() => false);
      setState(done ? '' : 'failed');
      return done;
    },
  };
}
const Failure = ({ children }: { children: ReactNode }) => (
  <p className='error' role='alert'>
    {children}
  </p>
);

function Notes({ notes, onErase }: { notes: Note[]; onErase?: (cid: string) => void }) {
  const [all, setAll] = useState(false);
  if (!notes.length) return null;
  return (
    <>
      <ul className='notes'>
        {(all ? notes : notes.slice(0, SHOWN)).map(({ cid, text, at }) => (
          <li key={cid}>
            <p>{text}</p>
            <p className='hint'>
              <time>{day(at)}</time>
              {onErase && (
                <button type='button' className='link' onClick={() => onErase(cid)}>
                  Delete
                </button>
              )}
            </p>
          </li>
        ))}
      </ul>
      {notes.length > SHOWN && (
        <button type='button' className='link' onClick={() => setAll(!all)}>
          {all ? 'Show fewer notes' : `Show all ${plural(notes.length, 'note')}`}
        </button>
      )}
    </>
  );
}
function Card({ profile, children, notes }: { profile: Profile; children?: ReactNode; notes?: ReactNode }) {
  const mac = useApp((s) => s.mac);
  const { key, name, about, seen } = profile;
  return (
    <article className='way person-card'>
      <Mark />
      <div>
        <h2>{name || 'No name'}</h2>
        {about && <p className='about'>{about}</p>}
        <p className='state'>
          <span>{lastSeen(seen)}</span>
          {mac ? (
            <code title={key}>{short(key)}</code>
          ) : (
            <a className='link' href={linkToPerson(key)}>
              {short(key)}
            </a>
          )}
        </p>
        {notes ?? <Notes notes={profile.notes} />}
      </div>
      <div className='buttons'>{children}</div>
    </article>
  );
}

// What other people learn, before anything is made.
const Before = () => (
  <dl className='before'>
    <Fact label='Your words stay public'>
      Your name, your notes and when you wrote them. Other people keep copies, so deleting something doesn’t take it back from everyone.
    </Fact>
    <Fact label='Your internet address'>
      Whoever loads your profile, and the servers that help them find it, see your IP address. It shows roughly where you are, and links your profile to anything else you
      share from here, such as a book.
    </Fact>
    <Fact label='When your Mac is on'>It signs a new version every few minutes, so anyone can see when you were last online.</Fact>
    <Fact label='How to show less'>
      Pick a name you don’t use elsewhere. Turn on a VPN for the whole Mac first, so people see its address instead of yours. Or run your profile on a server, with your
      own Bitsocial node.
    </Fact>
  </dl>
);
const valueOf = (form: HTMLFormElement): About => {
  const fields = new FormData(form);
  return { name: String(fields.get('name') ?? '').trim(), about: String(fields.get('about') ?? '').trim() };
};
const Fields = ({ name = '', about = '' }: Partial<About>) => (
  <>
    <label className='field'>
      Name
      <input name='name' required maxLength={MAX_NAME} defaultValue={name} autoComplete='off' spellCheck={false} />
    </label>
    <label className='field'>
      About you, if you like
      <textarea name='about' rows={2} maxLength={MAX_ABOUT} defaultValue={about} />
    </label>
  </>
);
function Create() {
  const { busy, failed, run } = useWork();
  const [connections, setConnections] = useState<Connections>();
  useEffect(() => {
    void bridge.connections().then(setConnections);
  }, []);
  const submit = (event: SyntheticEvent<HTMLFormElement, SubmitEvent>) => {
    event.preventDefault();
    const saved = event.nativeEvent.submitter?.dataset.saved === 'true';
    const server = new FormData(event.currentTarget).get('where') === 'server';
    const about = valueOf(event.currentTarget);
    void run(() => asking().create(about, { server, saved }));
  };
  return (
    <section className='lately' id='create'>
      <h2>Your profile</h2>
      <p>
        A profile is a page of your own, with a name and short notes. It lives on this Mac, not with a company. It needs no email, and you never need one to search,
        download or read.
      </p>
      <h3>What others will see</h3>
      <Before />
      <form className='profile-form' onSubmit={submit}>
        <Fields />
        {connections?.node && (
          <fieldset>
            <legend>Where it runs</legend>
            <label>
              <input type='radio' name='where' value='mac' defaultChecked /> This Mac
            </label>
            <label>
              <input type='radio' name='where' value='server' /> Your own Bitsocial node, from Connections
            </label>
          </fieldset>
        )}
        <div className='tools'>
          <button className='primary' disabled={busy}>
            {busy ? 'Making your profile…' : 'Make a public profile'}
          </button>
          <button className='quiet' data-saved='true' disabled={busy}>
            Use a key you saved
          </button>
        </div>
        {failed && <Failure>No profile was made. Check your connection, or the file with your key, and try again.</Failure>}
      </form>
    </section>
  );
}

function Own({ own }: { own: NonNullable<PeopleInfo['own']> }) {
  const { busy, failed, run } = useWork();
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState('');
  const post = async (event: SyntheticEvent) => {
    event.preventDefault();
    // The next note may be started before this one is out.
    if (await run(() => asking().post(note))) setNote((now) => (now === note ? '' : now));
  };
  const change = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const about = valueOf(event.currentTarget);
    void run(() => asking().edit(about)).then((done) => {
      if (done) setEditing(false);
    });
  };
  return (
    <section id='own'>
      <Card
        profile={own}
        notes={
          <>
            {editing ? (
              <form className='profile-form' onSubmit={change}>
                <Fields {...own} />
                <div className='tools'>
                  <button className='primary' disabled={busy}>
                    Save
                  </button>
                  <button type='button' className='quiet' onClick={() => setEditing(false)}>
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <form className='profile-form' onSubmit={(event) => void post(event)}>
                <label className='field'>
                  Write a note
                  <textarea name='note' rows={3} maxLength={MAX_NOTE} value={note} onChange={({ target }) => setNote(target.value)} />
                </label>
                <div className='tools'>
                  <button className='primary' disabled={busy || !note.trim()}>
                    {busy ? 'Working…' : 'Post publicly'}
                  </button>
                </div>
              </form>
            )}
            {failed && <Failure>That didn’t work. Try again in a moment.</Failure>}
            <Notes notes={own.notes} onErase={(cid) => void run(() => asking().erase(cid))} />
          </>
        }
      >
        <button type='button' className='secondary' onClick={() => void navigator.clipboard.writeText(own.key)}>
          Copy address
        </button>
        <button type='button' className='secondary' onClick={() => void asking().saveKey()}>
          Save your key
        </button>
        {!editing && (
          <button type='button' className='link' onClick={() => setEditing(true)}>
            Edit
          </button>
        )}
        <Act className='link' on='ask-delete-profile'>
          Delete profile
        </Act>
      </Card>
      <p className='hint aside'>
        {own.server ? 'It runs on your own Bitsocial node. ' : 'It runs on this Mac. While this Mac is off, people can still load it from anyone who follows you. '}
        Save your key now. Nobody can give you a new one, and without it you can’t move your profile to another Mac. A new Mac starts without your old notes.
      </p>
    </section>
  );
}

const problems: Record<Extract<Seen, { reason: string }>['reason'], string> = {
  address: 'That isn’t an address. It starts with 12D3KooW, or ends in .bso.',
  name: 'The servers that look up .bso names didn’t agree. Try again, or use the address that starts with 12D3KooW.',
  unknown: 'Nobody has that name.',
  timeout: 'Nobody answered. The owner and everyone who keeps a copy may be offline, so try again later.',
  other: 'That is the address of a community, not of a person.',
  worker: 'The app couldn’t connect to Bitsocial. Check your internet connection and try again.',
};
function Look({ people }: { people: PeopleInfo | null }) {
  const [found, setFound] = useState<Seen | 'looking'>();
  const look = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const typed = String(new FormData(event.currentTarget).get('address') ?? '').trim();
    setFound('looking');
    setFound(await bridge.person(typed).catch((): Seen => ({ reason: 'worker' })));
  };
  const profile = typeof found === 'object' && !('reason' in found) ? found : undefined;
  const known = profile && (people?.own?.key === profile.key || people?.following.some((p) => p.key === profile.key));
  return (
    <section className='lately' id='look'>
      <h2>Open somebody’s profile</h2>
      <form className='look' onSubmit={(event) => void look(event)}>
        <label>
          Their address
          <input
            name='address'
            required
            spellCheck={false}
            autoCapitalize='none'
            autoComplete='off'
            maxLength={120}
            placeholder='12D3KooW… or name.bso'
            defaultValue={app().mac ? '' : personAt(location.hash)}
          />
        </label>
        <button className='secondary' disabled={found === 'looking'}>
          {found === 'looking' ? 'Looking…' : 'Open'}
        </button>
      </form>
      <p className='hint'>The servers and computers that answer see your IP address and whose profile you asked for.</p>
      {typeof found === 'object' && 'reason' in found && <Failure>{problems[found.reason]}</Failure>}
      {profile && (
        <Card profile={profile}>
          {people && !known && (
            <button type='button' className='primary' onClick={() => void asking().follow(profile.key)}>
              Follow
            </button>
          )}
          {known && <span className='added'>{people?.own?.key === profile.key ? 'This is you' : 'Following'}</span>}
        </Card>
      )}
      {profile && people && !known && (
        <p className='hint aside'>
          If you follow {profile.name || 'them'}, this Mac keeps a copy and passes it on while they are away. People who get it from you see your IP address, and that you
          follow this profile.
        </p>
      )}
    </section>
  );
}

const switches: { name: Option; title: string; about: string }[] = [
  {
    name: 'background',
    title: 'Keep running when the window is closed',
    about: 'Your profile, the ones you follow and a book you share stay available. An icon in the menu bar shows it. Your Mac can still sleep.',
  },
  { name: 'login', title: 'Open at login', about: 'It starts in the background, without a window.' },
  { name: 'port', title: 'Ask your router for an open port', about: 'More people can then connect straight to this Mac. Not every router agrees.' },
];
export function Background({ people: { options } }: { people: PeopleInfo }) {
  return (
    <div className='switches'>
      {switches.map(({ name, title, about }) => (
        <label key={name} className='switch'>
          <input
            type='checkbox'
            role='switch'
            aria-label={title}
            checked={options[name]}
            disabled={name === 'login' && !options.background}
            onChange={({ target }) => void asking().option(name, target.checked)}
          />
          <span>
            {title}
            <small>{about}</small>
          </span>
        </label>
      ))}
    </div>
  );
}
const states: Record<PeopleInfo['node'], string> = {
  off: 'Off. It starts when you have a profile, follow somebody or open a profile.',
  starting: 'Starting…',
  on: 'Running.',
  failed: 'It stopped. The app tries again within a minute.',
};
function Node({ people }: { people: PeopleInfo }) {
  const [usage, setUsage] = useState<Usage | false>(false);
  const isOn = people.node === 'on';
  useEffect(() => {
    if (!isOn) return undefined;
    const ask = () => void asking().usage().then(setUsage);
    ask();
    const timer = setInterval(ask, 3000);
    return () => clearInterval(timer);
  }, [isOn]);
  return (
    <section className='lately' id='node'>
      <h2>In the background</h2>
      <Background people={people} />
      <p className='state' role='status'>
        <b>Bitsocial node</b> {states[people.node]}
      </p>
      {isOn && usage && (
        <dl className='usage'>
          <Fact label='Memory'>{bytes(usage.memory)}</Fact>
          <Fact label='Disk'>{bytes(usage.disk)}</Fact>
          <Fact label='Sent'>{bytes(usage.sent)}</Fact>
          <Fact label='Received'>{bytes(usage.received)}</Fact>
          <Fact label='Connected to'>{plural(usage.peers, 'computer')}</Fact>
          <Fact label='From outside'>
            {{ public: 'Others can connect straight to this Mac', private: 'Others need help to connect to this Mac', unknown: 'Not known yet' }[usage.reach]}
          </Fact>
        </dl>
      )}
    </section>
  );
}

export function PeoplePage({ people }: { people: PeopleInfo | null }) {
  return (
    <div className='indexers people-page'>
      <header>
        <h1>People</h1>
        <p>
          {people
            ? 'Readers can have a page of their own here, which they host themselves. Following somebody also keeps their page online.'
            : 'Readers can have a page of their own, which they host themselves in the Mac app. You can open any of them here, without an account.'}
        </p>
      </header>
      {people?.own && <Own own={people.own} />}
      {people && people.following.length > 0 && (
        <section id='following'>
          {people.following.map((profile) => (
            <Card key={profile.key} profile={profile}>
              <button type='button' className='secondary' onClick={() => void asking().unfollow(profile.key)}>
                Unfollow
              </button>
            </Card>
          ))}
        </section>
      )}
      <Look people={people} />
      {people ? (
        !people.own && <Create />
      ) : (
        <section className='lately'>
          <h2>Have one yourself</h2>
          <p>A browser stops when you close it, so it can’t keep a profile online. The Mac app can.</p>
          <Act className='secondary' on='keep' value='desktop'>
            About the Mac app
          </Act>
        </section>
      )}
      {people && <Node people={people} />}
    </div>
  );
}

export function DeleteProfile() {
  const { busy, failed, run } = useWork();
  return (
    <>
      <p>This empties your profile, deletes your key from this Mac and stops hosting it. People who kept a copy may still have the old one. You can’t undo this.</p>
      <button
        type='button'
        className='primary'
        disabled={busy}
        onClick={() =>
          void run(() => asking().remove()).then((done) => {
            if (done) commit({ dialog: null });
          })
        }
      >
        {busy ? 'Deleting…' : 'Delete profile'}
      </button>
      {failed && <Failure>It wasn’t deleted. Try again in a moment.</Failure>}
    </>
  );
}
