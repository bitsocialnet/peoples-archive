// The reader's profile, with their account and their key, and other people's profiles.
import { useEffect, useState } from 'react';
import type { ReactNode, SyntheticEvent } from 'react';
import { MAX_ABOUT, MAX_NAME, MAX_NOTE } from '../../profiles/profile.ts';
import type { Note, Profile } from '../../profiles/profile.ts';
import type { Me, Message, Option, People as Asking, PeopleInfo, Seen, Usage, Where } from '../bridge.ts';
import { go } from '../actions.ts';
import { linkToPerson } from '../lib/address.ts';
import { bytes, day, lastSeen, moment, plural, short } from '../lib/format.ts';
import type { Library } from '../lib/library.ts';
import { bridge, commit, useApp } from '../store.ts';
import { Act, Outside } from './act.tsx';
import { Icon, Portrait } from './graphics.tsx';
import { PassCard } from './pass.tsx';
import { summary, writer } from './results.tsx';
import { Fact } from './sources.tsx';
import { roomName } from './talk.tsx';

const SHOWN = 3;
const asking = (): Asking => {
  if (!bridge.desktop) throw Error('Only the Mac app can do this');
  return bridge.desktop.people;
};
// One thing at a time, and a word when it didn’t work.
export function useWork(): { busy: boolean; failed: boolean; run: (work: () => Promise<boolean>) => Promise<boolean> } {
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
export const Failure = ({ children }: { children: ReactNode }): ReactNode => (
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
// Copies what leads others to a profile. The Mac app has no address of its own to link to.
function CopyLink({ address }: { address: string }) {
  const mac = useApp((s) => s.mac);
  const [copied, setCopied] = useState(false);
  const copy = () => void navigator.clipboard.writeText(mac ? address : linkToPerson(address)).then(() => setCopied(true));
  return (
    <button type='button' className='quiet' onClick={copy}>
      <Icon name='copy' />
      {copied ? 'Copied' : mac ? 'Copy address' : 'Copy link'}
    </button>
  );
}
// Who it is. Without a profile there is only a name.
function Head({ profile, name, address, children }: { profile?: Profile; name: string; address: string; children?: ReactNode }) {
  const { about = '', picture = '', since = 0, seen = 0 } = profile ?? {};
  return (
    <header className='profile-head'>
      <Portrait profile={{ key: address, name, picture }} />
      <div>
        <h1 title={'Key: ' + address}>{name}</h1>
        {about && <p className='about'>{about}</p>}
        {(since > 0 || seen > 0) && (
          <p className='facts'>
            {since > 0 && <span>Joined {day(since)}</span>}
            {seen > 0 && <span>{lastSeen(seen)}</span>}
          </p>
        )}
        <div className='tools'>{children}</div>
      </div>
    </header>
  );
}
// What somebody wrote in the communities that the reader follows. Nobody keeps a list of everything.
function Posts({ address, library, isOwn = false }: { address: string; library: Library; isOwn?: boolean }) {
  const [all, setAll] = useState(false);
  const posts = library.topics.filter((m) => m.author === address).toSorted((a, b) => b.timestamp - a.timestamp);
  const titleOf = (m: Message) => m.title || library.topics.find((x) => x.cid === m.thread)?.title || 'A discussion';
  const nameOf = (key: string) => {
    const room = library.rooms.find((r) => r.key === key);
    return room ? roomName(room) : short(key);
  };
  if (!posts.length && !isOwn) return null;
  return (
    <section className='lately' id='posts'>
      <h2>In the Forum</h2>
      {posts.length ? (
        <ul className='profile-posts'>
          {(all ? posts : posts.slice(0, 5)).map((m) => (
            <li key={m.cid}>
              <Act className='link' on='forum-thread' value={`${m.community}/${m.thread}`}>
                {titleOf(m)}
              </Act>
              {m.text && <p>{summary({ ...m, title: '' })}</p>}
              <p className='hint'>
                {nameOf(m.community)} · <time>{day(m.timestamp)}</time>
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <p className='hint'>What you write in communities shows up here.</p>
      )}
      {posts.length > 5 && (
        <button type='button' className='link' onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${posts.length}`}
        </button>
      )}
    </section>
  );
}

// Before there is a name: what a profile is, and who has it.
function Join({ library: { me, service } }: { library: Library }) {
  return (
    <>
      <header>
        <h1>Your profile</h1>
        <p>Your name, a picture, a few words about you, and what you write. You need one to write here, never to search, read or download.</p>
        <div className='tools'>
          <Act className='primary' on='account'>
            {me?.step === 'code' ? 'Type the code we emailed you' : me?.step === 'file' ? 'Finish saving your key' : 'Sign up'}
          </Act>
          {!me?.step && (
            <Act className='secondary' on='account' value='login'>
              Log in
            </Act>
          )}
          {!me?.step && (
            <Act className='link' on='account' value='key'>
              Continue without email
            </Act>
          )}
        </div>
      </header>
      <dl className='before'>
        <Fact label='One account'>It works in every Bitsocial app, on all your devices.</Fact>
        <Fact label='Your key'>
          Your name belongs to a key that is made on this device. The account keeps it locked with your password, so nobody else can write as you.
        </Fact>
        <Fact label='Who runs it'>
          {service} keeps your profile online. It can’t change what you wrote, but it could turn somebody away. With a copy of your key you can move your profile to a
          computer of your own whenever you like.{' '}
          <Act className='link' on='own-node'>
            How that works
          </Act>
        </Fact>
      </dl>
    </>
  );
}

function Edit({ me, onDone }: { me: Me; onDone: () => void }) {
  const { busy, failed, run } = useWork();
  const page = me.profile?.page;
  const save = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const value = (name: string) => String(fields.get(name) ?? '').trim();
    void run(() => bridge.me.edit({ name: value('name'), about: value('about'), picture: value('picture') })).then((done) => done && onDone());
  };
  return (
    <form className='profile-form' onSubmit={save}>
      <label className='field'>
        Name
        <input name='name' required pattern='.*\S.*' maxLength={MAX_NAME} defaultValue={me.unnamed ? '' : me.name} autoComplete='off' spellCheck={false} />
      </label>
      {page && (
        <>
          <label className='field'>
            About you
            <textarea name='about' rows={3} maxLength={MAX_ABOUT} defaultValue={page.about} />
          </label>
          <label className='field'>
            Address of a picture
            <input
              name='picture'
              type='url'
              pattern='https://.*'
              maxLength={500}
              defaultValue={page.picture}
              placeholder='https://'
              autoComplete='off'
              spellCheck={false}
            />
            <small>The site that has the picture sees the IP address of everyone who opens your profile.</small>
          </label>
        </>
      )}
      <div className='tools'>
        <button className='primary' disabled={busy}>
          {busy ? 'Saving…' : 'Save'}
        </button>
        <button type='button' className='quiet' onClick={onDone}>
          Cancel
        </button>
      </div>
      {failed && <Failure>That wasn’t saved. Try again in a moment.</Failure>}
    </form>
  );
}
function Write({ me }: { me: Me }) {
  const { busy, failed, run } = useWork();
  const [note, setNote] = useState('');
  const post = async (event: SyntheticEvent) => {
    event.preventDefault();
    // The next note may be started before this one is out.
    if (await run(() => bridge.me.post(note))) setNote((now) => (now === note ? '' : now));
  };
  const notes = me.profile?.page.notes ?? [];
  return (
    <section className='lately' id='notes'>
      <h2>Notes</h2>
      <form className='profile-form' onSubmit={(event) => void post(event)}>
        <label className='field'>
          Write a note on your profile
          <textarea name='note' rows={3} maxLength={MAX_NOTE} value={note} onChange={({ target }) => setNote(target.value)} />
        </label>
        <div className='tools'>
          <button className='primary' disabled={busy || !note.trim()}>
            {busy ? 'Working…' : 'Post publicly'}
          </button>
        </div>
      </form>
      {failed && <Failure>That didn’t work. Try again in a moment.</Failure>}
      <Notes notes={notes} onErase={(cid) => void run(() => bridge.me.erase(cid))} />
    </section>
  );
}

// One thing that the reader can see to, with what to do about it on the right.
const Row = ({ title, children, tools }: { title: string; children: ReactNode; tools?: ReactNode }) => (
  <li>
    <div>
      <h3>{title}</h3>
      {children}
    </div>
    {tools && <div className='inline-tools'>{tools}</div>}
  </li>
);
const places: Record<Where, string> = { account: 'With your account', node: 'On your own Bitsocial node', mac: 'On this Mac' };
function Place({ me }: { me: Me }) {
  const mac = useApp((s) => s.mac);
  const [open, setOpen] = useState(false);
  const [node, setNode] = useState('');
  const dialog = useApp((s) => s.dialog);
  const { busy, failed, run } = useWork();
  const { profile, account, hosting, full, moving } = me;
  useEffect(() => {
    void bridge.connections().then((connections) => setNode(connections.node));
  }, [dialog]);
  const where = profile?.where;
  // Which one didn’t answer, or didn’t take the key.
  const asked = moving ?? where;
  const offered = (['account', 'node', ...(mac ? ['mac' as const] : [])] as const).filter((place) => place !== where);
  const about: Record<Where, string> = {
    account: account ? `${account.host} keeps it online day and night.` : 'Sign up first. Your account keeps it online day and night.',
    node: node || where === 'node' ? 'Your own Bitsocial node keeps it online.' : 'A computer of your own keeps it online, without anybody else.',
    mac: 'It runs on this Mac, and is online while the Mac is. People who load it see your IP address.',
  };
  // `address` is when the guide has to ask for the address of the node. It moves the profile there itself.
  const move = (work: () => Promise<boolean | 'address'>): void =>
    void run(async () => {
      const done = await work();
      if (done === 'address') commit({ dialog: { kind: 'own-node' } });
      return !!done;
    }).then((done) => done && setOpen(false));
  const state =
    hosting === 'busy'
      ? 'Loading it…'
      : hosting === 'elsewhere'
        ? 'Another computer has your profile, and only one can. Choose where it should be.'
        : hosting === 'failed'
          ? `${asked === 'node' ? 'Your node' : (account?.host ?? 'The service')} didn’t answer, so ${moving ? 'your profile may not be there yet' : 'this may not be the newest version'}.`
          : hosting === 'refused'
            ? asked === 'node' || !account
              ? 'Your node doesn’t take the key in its address anymore. Check it under Connections.'
              : `${account.host} ended your session here. Log in again to change your profile.`
            : full
              ? `${full.where === 'node' ? 'Your node' : (account?.host ?? 'The service')} has reached its daily limit of new free profiles. Try again after ${moment(full.retryAt)}.`
              : where
                ? about[where]
                : 'You have no public profile yet. People see your name next to what you write.';
  return (
    <Row
      title={where || (hosting && !full) ? 'Your public profile' : 'No public profile'}
      tools={
        <>
          {hosting === 'refused' && account && asked !== 'node' && (
            <Act className='link' on='account' value='login'>
              Log in again
            </Act>
          )}
          {(hosting === 'refused' || hosting === 'failed') && asked === 'node' && (
            <Act className='link' on='connections'>
              Connections
            </Act>
          )}
          {(hosting === 'failed' || full) && (
            <button type='button' className='link' onClick={() => move(bridge.me.retry)}>
              Try again
            </button>
          )}
          {hosting !== 'busy' && (where || moving || hosting !== 'refused') && (
            <button type='button' className='link' aria-expanded={open} onClick={() => setOpen(!open)}>
              {open ? 'Close' : where || hosting === 'elsewhere' ? 'Move it' : 'Make one'}
            </button>
          )}
          {where && (
            <Act className='link' on='ask-delete-profile'>
              Delete it
            </Act>
          )}
        </>
      }
    >
      <p role='status'>{state}</p>
      {open && (
        <ul className='profile-places'>
          {offered.map((place) => (
            <li key={place}>
              <button
                type='button'
                className='secondary'
                disabled={busy || hosting === 'busy' || (place === 'account' && !account)}
                onClick={() => move(() => (place === 'node' && !node ? Promise.resolve('address') : bridge.me.move(place)))}
              >
                {places[place]}
              </button>
              <p className='hint'>
                {about[place]}{' '}
                {place === 'node' && (
                  <Act className='link' on='own-node'>
                    How to run one
                  </Act>
                )}
              </p>
            </li>
          ))}
        </ul>
      )}
      {open && where && <p className='hint'>Your name, picture and words move along. Your notes stay behind.</p>}
      {open && failed && <Failure>That didn’t work, so nothing has moved. Try again later.</Failure>}
    </Row>
  );
}
function Mine({ me, library: { earlier } }: { me: Me; library: Library }) {
  const mac = useApp((s) => s.mac);
  const { account, backedUp, name, key } = me;
  const here = mac ? 'on this Mac' : 'in this browser';
  return (
    <section className='lately' id='account'>
      <h2>Account and key</h2>
      <ul className='profile-rows'>
        {account ? (
          <Row
            title='Bitsocial account'
            tools={
              <>
                {account.settings && (
                  <Outside className='link' to={account.settings}>
                    Account settings
                  </Outside>
                )}
                <Act className='link' on='ask-log-out'>
                  Log out
                </Act>
              </>
            }
          >
            <p>
              {account.email}, with {account.host}. Use it in every Bitsocial app.
            </p>
          </Row>
        ) : (
          <Row
            title='No account'
            tools={
              <>
                <Act className='link' on='account' value='join'>
                  Sign up with email
                </Act>
                <Act className='link' on='ask-forget'>
                  Remove my key
                </Act>
              </>
            }
          >
            <p>Your key is only {here} and in the file you saved. An account brings it to your other devices and apps, and gives you a public profile.</p>
          </Row>
        )}
        <Row
          title='Your key'
          tools={
            <button type='button' className={backedUp ? 'link' : 'secondary'} onClick={() => void bridge.me.save()}>
              Save your key
            </button>
          }
        >
          <p>
            {backedUp
              ? 'You saved a copy. Keep it where you keep your passwords.'
              : 'You haven’t saved a copy yet. Nobody can reset a forgotten password, and with the file you can always go on under this name.'}
          </p>
          <details>
            <summary>Address</summary>
            <code>{key}</code>
          </details>
        </Row>
        <Place me={me} />
        {earlier.map((e) => (
          <Row
            key={e.key}
            title={`${e.name}, a key you used before`}
            tools={
              <>
                <button type='button' className='link' onClick={() => void bridge.me.saveEarlier(e.key)}>
                  Save it
                </button>
                <button type='button' className='link' onClick={() => commit({ dialog: { kind: 'drop-earlier', earlier: e } })}>
                  Delete it
                </button>
              </>
            }
          >
            <p>
              It was {here} before you logged in as {name}.
            </p>
          </Row>
        ))}
      </ul>
    </section>
  );
}
function Own({ me, library }: { me: Me; library: Library }) {
  const [editing, setEditing] = useState(false);
  const { key, name, unnamed, profile } = me;
  // It may have changed on another device.
  useEffect(() => {
    void bridge.me.refresh();
  }, [key]);
  const isEditing = editing || !!unnamed;
  return (
    <>
      <Head profile={profile?.page} name={name} address={key}>
        {!isEditing && (
          <button type='button' className='secondary' onClick={() => setEditing(true)}>
            {profile ? 'Edit profile' : 'Change name'}
          </button>
        )}
        <CopyLink address={key} />
      </Head>
      {unnamed && <p>You’re logged in. Choose the name that others see here.</p>}
      {isEditing && <Edit key={profile ? 'page' : 'name'} me={me} onDone={() => setEditing(false)} />}
      {profile && <Write me={me} />}
      <Posts address={key} library={library} isOwn />
      <Mine me={me} library={library} />
    </>
  );
}

const problems: Record<Extract<Seen, { reason: string }>['reason'], string> = {
  address: 'That isn’t an address. It starts with 12D3KooW, or ends in .bso.',
  name: 'The servers that look up .bso names didn’t agree. Try again, or use the address that starts with 12D3KooW.',
  unknown: 'Nobody has that name.',
  timeout: 'No profile was found. This person may not have one, or everyone who has it is offline.',
  other: 'That is the address of a community, not of a person.',
  worker: 'The app couldn’t connect to Bitsocial. Check your internet connection and try again.',
};
const isAddress = (typed: string) => /^[A-Za-z0-9.-]{1,120}$/.test(typed);
function Find() {
  const [failed, setFailed] = useState(false);
  const open = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const typed = String(new FormData(event.currentTarget).get('address') ?? '').trim();
    setFailed(!isAddress(typed));
    if (isAddress(typed)) go('profile', { person: typed });
  };
  return (
    <section className='lately' id='find-person'>
      <h2>Find somebody</h2>
      <form className='look' onSubmit={open}>
        <label>
          The address of their profile
          <input name='address' required spellCheck={false} autoCapitalize='none' autoComplete='off' maxLength={120} placeholder='name.bso' />
        </label>
        <button className='secondary'>Open</button>
      </form>
      {failed && <Failure>{problems.address}</Failure>}
    </section>
  );
}
function Following({ people }: { people: PeopleInfo }) {
  if (!people.following.length) return null;
  return (
    <section className='lately' id='following'>
      <h2>Following</h2>
      <ul className='profile-rows'>
        {people.following.map(({ key, name, about }) => (
          <Row
            key={key}
            title={name || short(key)}
            tools={
              <>
                <Act className='link' on='person' value={key}>
                  Open
                </Act>
                <button type='button' className='link' onClick={() => void asking().unfollow(key)}>
                  Unfollow
                </button>
              </>
            }
          >
            {about && <p>{about}</p>}
          </Row>
        ))}
      </ul>
    </section>
  );
}

// Somebody else. Looking them up shows the reader's IP address to others, so somebody who
// reads no community yet, and so has contacted nobody, says so first.
function Person({ address, library }: { address: string; library: Library }) {
  const { people, rooms, topics } = library;
  const isKnown = rooms.length > 0 || people?.node === 'on';
  const [found, setFound] = useState<Seen | 'looking' | undefined>(isKnown ? 'looking' : undefined);
  const kept = people?.following.find((p) => p.key === address);
  const look = async () => {
    setFound('looking');
    setFound(await bridge.person(address).catch((): Seen => ({ reason: 'worker' })));
  };
  useEffect(() => {
    if (isKnown) void bridge.person(address).then(setFound, () => setFound({ reason: 'worker' }));
  }, [address, isKnown]);
  const profile = typeof found === 'object' && !('reason' in found) ? found : kept;
  const key = profile?.key ?? address;
  const wrote = topics.find((m) => m.author === key);
  const name = profile?.name || (wrote && writer(wrote)) || short(address);
  const isFollowed = people?.following.some((p) => p.key === key);
  return (
    <div id='person'>
      <button type='button' className='link back' onClick={() => go('profile')}>
        <Icon name='back' />
        Your profile
      </button>
      <Head profile={profile} name={name} address={key}>
        {people && profile && (
          <button type='button' className='secondary' onClick={() => void (isFollowed ? asking().unfollow(key) : asking().follow(key))}>
            {isFollowed ? 'Unfollow' : 'Follow'}
          </button>
        )}
        <CopyLink address={address} />
      </Head>
      {!found && !profile && (
        <div className='forum-note'>
          <p>The servers and computers that answer see your IP address and whose profile you asked for.</p>
          <button type='button' className='secondary' onClick={() => void look()}>
            Open this profile
          </button>
        </div>
      )}
      {found === 'looking' && !profile && (
        <p className='hint' role='status'>
          Looking for this profile…
        </p>
      )}
      {typeof found === 'object' && 'reason' in found && (
        <div className='tools'>
          <Failure>{problems[found.reason]}</Failure>
          <button type='button' className='link' onClick={() => void look()}>
            Try again
          </button>
        </div>
      )}
      {profile && people && !isFollowed && (
        <p className='hint'>If you follow {name}, this Mac keeps a copy and passes it on while they are away. People who get it from you see your IP address.</p>
      )}
      {profile && profile.notes.length > 0 && (
        <section className='lately'>
          <h2>Notes</h2>
          <Notes notes={profile.notes} />
        </section>
      )}
      <Posts address={key} library={library} />
    </div>
  );
}

const switches: { name: Option; title: string; about: string }[] = [
  {
    name: 'background',
    title: 'Keep running when the window is closed',
    about: 'Your profile, the ones you follow and a file you share stay available. An icon in the menu bar shows it. Your Mac can still sleep.',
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
  off: 'Off. It starts when this Mac has your profile, or when you follow somebody.',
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

export function ProfilePage({ library, person }: { library: Library; person: string }) {
  const { me, people } = library;
  if (person && person !== me?.key)
    return (
      <div className='page profile-page'>
        <Person key={person} address={person} library={library} />
      </div>
    );
  return (
    <div className='page profile-page'>
      {me?.kept ? <Own key={me.key} me={me} library={library} /> : <Join library={library} />}
      <PassCard library={library} />
      {people && <Following people={people} />}
      <Find />
      {people && <Node people={people} />}
    </div>
  );
}

export function DeleteProfile() {
  const { busy, failed, run } = useWork();
  return (
    <>
      <p>This empties your profile and takes it down. People who kept a copy may still have the old one. You keep your name, your key and your account.</p>
      <button type='button' className='primary' disabled={busy} onClick={() => void run(bridge.me.unpublish).then((done) => done && commit({ dialog: null }))}>
        {busy ? 'Deleting…' : 'Delete profile'}
      </button>
      {failed && <Failure>It wasn’t deleted. Try again in a moment.</Failure>}
    </>
  );
}
