// What readers say about a book, and writing about it.
import { useRef, useState } from 'react';
import type { SyntheticEvent } from 'react';
import { MAX_NAME } from '../../profiles/profile.ts';
import { bookAt } from '../../talk/about.ts';
import { MAX_TEXT } from '../../talk/messages.ts';
import type { Asked, Browser, Draft, Me, Message, RoomInfo } from '../bridge.ts';
import { day, plural, short } from '../lib/format.ts';
import { nounOf } from '../lib/kinds.ts';
import { byline, isPublic, kindAs, messagesOn, subjectId } from '../lib/library.ts';
import type { Book, Library } from '../lib/library.ts';
import { bridge, commit, useApp } from '../store.ts';
import type { Shown } from '../store.ts';
import { draftKey, reply, send, takeBack, useWriting, write } from '../writing.ts';
import { Act } from './act.tsx';
import { Badge, Cover, Icon } from './graphics.tsx';
import { Fact } from './collections.tsx';
import { summary, writer } from './results.tsx';

export const roomName = ({ title, key }: Pick<RoomInfo, 'title' | 'key'>): string => title || short(key);

// Signed text stays text. Only the exact address of a book that is here turns into a control of our own.
function Said({ text, book, library }: { text: string; book: Book; library: Library }) {
  return text.split(/(https?:\/\/[^\s<>"]*[^\s<>".,!?)])/g).map((part, i) => {
    if (i % 2 === 0) return part;
    const edition = /^https:\/\/www\.gutenberg\.org\/ebooks\/([1-9]\d{0,8})$/.exec(part)?.[1];
    const id = edition ? 'gutenberg:' + edition : bookAt(part);
    const label = edition ? 'Gutenberg #' + edition : part;
    const other = id === subjectId(book) ? undefined : [...library.rows, ...library.talked].find((b) => subjectId(b) === id);
    if (!other) return label;
    return (
      <Act key={i} className='link' on='about' value={other.id}>
        {edition ? label : other.title}
      </Act>
    );
  });
}

// `isTwin` is whether somebody else here writes under the same name.
type PostProps = { message: Message; under: boolean; isTwin: boolean; book: Book; library: Library };
function Post({ message: m, under, isTwin, book, library }: PostProps) {
  const [replying, setReplying] = useState(false);
  const mac = useApp((s) => s.mac);
  const { rooms, me } = library;
  // The web app asks for a name when somebody posts. The Mac app needs a profile first.
  const canWrite = isPublic(book) && !m.waiting && (!mac || !!me) && rooms.some((room) => room.key === m.community);
  const problem = useWriting((s) => (s.problem?.key === m.cid && !replying ? s.problem.text : ''));
  return (
    <li className={under ? 'reply' : undefined}>
      <Badge name={writer(m)} id={m.author} round />
      <div>
        <p className='by'>
          <b title={'Key: ' + m.author}>{writer(m)}</b>
          {m.mine ? <span className='you'>You</span> : isTwin && <code title={'Key: ' + m.author}>{'…' + m.author.slice(-6)}</code>}
          <time>{day(m.timestamp)}</time>
        </p>
        {m.cid === m.thread ? m.title && !m.title.startsWith(book.title) && <h4>{m.title}</h4> : !under && <p className='to'>{`In reply to “${m.title || 'a post'}”`}</p>}
        {m.text && (
          <p className='words'>
            <Said text={m.text} book={book} library={library} />
          </p>
        )}
        {m.waiting && (
          <p className='hint'>{m.waiting === 'approval' ? 'Waiting for a moderator to approve it.' : 'Sent. Others see it once the community publishes it.'}</p>
        )}
        {problem && (
          <p className='error' role='alert'>
            {problem}
          </p>
        )}
        {canWrite && (
          <p className='tools'>
            <button type='button' className='link' aria-expanded={replying} onClick={() => setReplying(!replying)}>
              {replying ? 'Close' : 'Reply'}
            </button>
            {m.mine && me?.kept && (
              <Act className='link' on='ask-take-back' value={m.cid}>
                Delete
              </Act>
            )}
          </p>
        )}
        {replying && <Compose book={book} library={library} to={m} onSent={() => setReplying(false)} />}
      </div>
    </li>
  );
}

function RoomNotes({ room: { notes, rules } }: { room: RoomInfo }) {
  return (
    <>
      {notes.map((note) => (
        <p key={note} className='hint note'>
          {note}
        </p>
      ))}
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
    </>
  );
}
type ComposeProps = { book: Book; library: Library; to?: Message; onSent?: () => void };
function Compose({ book, library: { rooms, me }, to, onSent }: ComposeProps) {
  const about = subjectId(book);
  const key = draftKey({ about, parent: to?.cid });
  const text = useWriting((s) => s.drafts[key] ?? '');
  const busy = useWriting((s) => s.sending === key);
  const problem = useWriting((s) => (s.problem?.key === key ? s.problem.text : ''));
  const chosen = useWriting((s) => s.room);
  const [isOpen, setOpen] = useState(!!to);
  const room = rooms.find((r) => r.key === (to ? to.community : chosen)) ?? rooms[0];
  const submit = async (event: SyntheticEvent) => {
    event.preventDefault();
    const by = byline(book);
    const draft: Draft = { community: room.key, about, title: book.title + (by && ` (${by})`), text, ...(to && { parent: to.cid }) };
    await send(draft);
    if (to && !(key in useWriting.getState().drafts)) onSent?.();
  };
  return (
    <form className='compose' onSubmit={(event) => void submit(event)}>
      <label>
        <span>{to ? `Reply to ${writer(to)}` : `Write about this ${nounOf(kindAs(book))}`}</span>
        <textarea
          name='message'
          rows={isOpen || text ? 4 : 1}
          maxLength={MAX_TEXT}
          autoFocus={!!to}
          value={text}
          disabled={busy}
          onFocus={() => setOpen(true)}
          onChange={({ target }) => write(key, target.value)}
        />
      </label>
      {(isOpen || text) && (
        <>
          {!to && rooms.length > 1 && (
            <label className='where'>
              <span>Community</span>
              <select value={room.key} onChange={({ target }) => useWriting.setState({ room: target.value })}>
                {rooms.map((r) => (
                  <option key={r.key} value={r.key}>
                    {roomName(r)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <p className='hint'>{`Public${me?.kept ? `, as ${me.name},` : ''} in ${roomName(room)}. The computers that carry it there see your IP address.`}</p>
          <RoomNotes room={room} />
          <button className='primary' disabled={busy || !text.trim()}>
            {busy ? 'Posting…' : 'Post publicly'}
          </button>
        </>
      )}
      {problem && (
        <p className='error' role='alert'>
          {problem}
        </p>
      )}
    </form>
  );
}

export function Conversation({ book, shown }: { book: Book; shown: Shown }) {
  const mac = useApp((s) => s.mac);
  const { library, messages } = shown;
  const { connected, title, rooms, me } = library;
  const list = messagesOn(messages, book);
  const nothing = !isPublic(book)
    ? connected
      ? `Nobody has written about this edition yet. Posts in ${title || 'this community'} appear here when they link to Gutenberg #${book.pg}.`
      : 'Start the private trial again to see what people say about this edition.'
    : rooms.length
      ? `Nobody has written about this ${nounOf(kindAs(book))} in ${rooms.length > 1 ? `your ${rooms.length} communities` : roomName(rooms[0])} yet.`
      : 'People write about files in communities they run themselves. Add one to see what they say, and to write here.';
  return (
    <section className='talk'>
      <h3>
        What people say{list.length > 0 && ' '}
        {list.length > 0 && <small>{list.length}</small>}
      </h3>
      {list.length > 0 ? (
        <ul>
          {list.map((m) => (
            <Post
              key={m.cid}
              message={m}
              under={m.cid !== m.thread && list.some((x) => x.cid === m.thread)}
              isTwin={list.some((x) => x.author !== m.author && writer(x) === writer(m))}
              book={book}
              library={library}
            />
          ))}
        </ul>
      ) : (
        <p className='hint'>{nothing}</p>
      )}
      {isPublic(book) &&
        (!rooms.length ? (
          <Act className='secondary' on='add-community'>
            Add a community
          </Act>
        ) : mac && !me ? (
          <p className='hint'>
            To write here,{' '}
            <Act className='link' on='community'>
              make a profile first
            </Act>
            .
          </p>
        ) : (
          <Compose key={book.id} book={book} library={library} />
        ))}
    </section>
  );
}

// The newest messages about books, wherever they were written.
const LATEST = 20;
export function Latest({ library: { talk, talked, rows, rooms } }: { library: Library }) {
  const latest = talk
    .flatMap((message) => {
      const book = [...rows, ...talked].find((b) => message.about.includes(subjectId(b)));
      return book ? [{ message, book }] : [];
    })
    .sort((a, b) => b.message.timestamp - a.message.timestamp)
    .slice(0, LATEST);
  if (!latest.length) return rooms.length ? <p>Nobody has written about one of your files yet. Open any of them to be the first.</p> : null;
  return (
    <ul className='latest'>
      {latest.map(({ message: m, book }) => (
        <li key={m.cid}>
          <Act className='jacket' on='about' value={book.id} aria-label={`Open ${book.title}`}>
            <Cover book={book} />
          </Act>
          <div>
            <h3>
              <Act on='about' value={book.id}>
                {book.title}
              </Act>
            </h3>
            <p className='words'>{summary(m)}</p>
            <p className='by'>
              <Badge name={writer(m)} id={m.author} round />
              <b title={'Key: ' + m.author}>{writer(m)}</b>
              {m.mine && <span className='you'>You</span>}
              <time>{day(m.timestamp)}</time>
              <Act className='link' on='about' value={book.id} aria-label={`Reply to ${writer(m)} about ${book.title}`}>
                Reply
              </Act>
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}

// The communities where the reader reads and writes.
export function Rooms({ library: { rooms } }: { library: Library }) {
  const [checking, setChecking] = useState(false);
  const check = () => {
    setChecking(true);
    void bridge.listen().finally(() => setChecking(false));
  };
  return (
    <section className='lately' id='rooms'>
      <h2>Communities</h2>
      <p>
        {rooms.length
          ? 'What people write here about a file shows up on its page. The app reads whole communities, so none of them learns which file you look at.'
          : 'People write about files in communities they run themselves. Add one, and what they say there shows up here and on each file’s page.'}
      </p>
      {rooms.length > 0 && (
        <ul className='rooms'>
          {rooms.map((room) => (
            <li key={room.key}>
              <Badge name={roomName(room)} id={room.key} />
              <div>
                <h3 title={room.key}>{roomName(room)}</h3>
                <p className='hint'>
                  {room.at ? `Last checked ${day(room.at)}.` : 'Not checked yet.'}
                  {room.listed && ' One of your collections comes from here.'}
                </p>
              </div>
              {!room.listed && (
                <Act className='link' on='leave' value={room.key} aria-label={'Remove ' + roomName(room)}>
                  Remove
                </Act>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className='tools'>
        <Act className={rooms.length ? 'secondary' : 'primary'} on='add-community'>
          Add a community
        </Act>
        {rooms.length > 0 && (
          <button type='button' className='quiet' disabled={checking} onClick={check}>
            <Icon name='refresh' />
            {checking ? 'Checking…' : 'Check for new messages'}
          </button>
        )}
      </div>
    </section>
  );
}

const browser = (): Browser => {
  if (!bridge.browser) throw Error('Only the web app can do this');
  return bridge.browser;
};
function UseSavedKey({ onDone }: { onDone: () => void }) {
  const field = useRef<HTMLInputElement>(null);
  const [failed, setFailed] = useState(false);
  const open = async (file?: File) => {
    if (!file) return;
    const text = await file.slice(0, 10_000).text();
    const done = await browser()
      .me.restore(text)
      .catch(() => false);
    setFailed(!done);
    if (done) onDone();
  };
  return (
    <>
      <button type='button' className='quiet' onClick={() => field.current?.click()}>
        Use a key you saved
      </button>
      <input
        ref={field}
        type='file'
        accept='.txt,text/plain'
        hidden
        aria-label='The file with your key'
        onChange={({ target }) => {
          void open(target.files?.[0]);
          target.value = '';
        }}
      />
      {failed && (
        <p className='error' role='alert'>
          That file has no key in it. It is called something like “Your name key.txt”.
        </p>
      )}
    </>
  );
}

// Before the first message: what others will see, a name, and the file with the key.
export function MakeName({ me, draft }: { me: Me | null; draft?: Draft }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const finish = () => {
    commit({ dialog: null });
    if (draft) void send(draft);
  };
  const run = async (work: () => Promise<boolean>) => {
    setBusy(true);
    const done = await work().catch(() => false);
    setBusy(false);
    setFailed(!done);
    return done;
  };
  const trouble = failed && (
    <p className='error' role='alert'>
      The browser didn’t keep your key. It may be out of space, or this may be a private window.
    </p>
  );
  if (me && !me.kept)
    return (
      <>
        <p>
          Your browser just saved a file with the key to <b>{me.name}</b>. If you clear this browser’s data without that file, the name is gone for good. Nobody can give
          you a new key.
        </p>
        <p>Anyone who has the file can write as you, so keep it where you keep your passwords.</p>
        <button type='button' className='primary' disabled={busy} onClick={() => void run(browser().me.confirm).then((done) => done && finish())}>
          {draft ? 'I’ve saved it, post my message' : 'I’ve saved it'}
        </button>
        <div className='tools'>
          <button type='button' className='quiet' onClick={() => void browser().me.save()}>
            <Icon name='download' />
            Save it again
          </button>
          <button type='button' className='quiet' disabled={busy} onClick={() => void run(browser().me.remove)}>
            Start over
          </button>
        </div>
        {trouble}
      </>
    );
  return (
    <>
      <p>
        You make a name here once, with no email and no account. It comes with a key: a small file that proves the name is yours. You don’t need one to search or read.
      </p>
      <dl className='before'>
        <Fact label='Your words stay public'>
          Your name, what you write and when. Other people keep copies, so deleting something doesn’t take it back from everyone. Anyone can see which messages are by the
          same key.
        </Fact>
        <Fact label='Your internet address'>The servers and computers that carry your message see your IP address, which shows roughly where you are.</Fact>
        <Fact label='How to show less'>Pick a name you don’t use elsewhere, and turn on a VPN before you post.</Fact>
      </dl>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const name = String(new FormData(event.currentTarget).get('name') ?? '');
          void run(() => browser().me.create(name));
        }}
      >
        <label className='field'>
          Name
          <input name='name' required pattern='.*\S.*' maxLength={MAX_NAME} autoComplete='off' spellCheck={false} />
        </label>
        <button className='primary' disabled={busy}>
          Make my name and save the key
        </button>
        <div className='tools'>
          <UseSavedKey onDone={finish} />
        </div>
        {trouble}
      </form>
    </>
  );
}

// The reader's name in the web app. The Mac app has a profile instead.
export function MyName({ me }: { me: Me | null }) {
  const [renaming, setRenaming] = useState(false);
  if (!me?.kept)
    return (
      <section className='lately' id='name'>
        <h2>Write under a name</h2>
        <p>To write here you need a name, which you make here in a minute. There is no email and no account.</p>
        <div className='tools'>
          <Act className='secondary' on='make-name'>
            {me ? 'Finish saving your key' : 'Make a name'}
          </Act>
        </div>
      </section>
    );
  const rename = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (await browser().me.rename(String(new FormData(event.currentTarget).get('name') ?? ''))) setRenaming(false);
  };
  return (
    <section id='name'>
      <article className='way person-card'>
        <Badge name={me.name} id={me.key} round />
        <div>
          <h2 title={'Key: ' + me.key}>{me.name}</h2>
          <p className='state'>
            <span>You write under this name</span>
          </p>
          {renaming && (
            <form className='profile-form' onSubmit={(event) => void rename(event)}>
              <label className='field'>
                New name, for what you write from now on
                <input name='name' required pattern='.*\S.*' maxLength={MAX_NAME} defaultValue={me.name} autoComplete='off' spellCheck={false} />
              </label>
              <div className='tools'>
                <button className='primary'>Save</button>
                <button type='button' className='quiet' onClick={() => setRenaming(false)}>
                  Cancel
                </button>
              </div>
            </form>
          )}
        </div>
        <div className='buttons'>
          <button type='button' className='secondary' onClick={() => void browser().me.save()}>
            Save your key
          </button>
          {!renaming && (
            <button type='button' className='link' onClick={() => setRenaming(true)}>
              Rename
            </button>
          )}
          <Act className='link' on='ask-forget'>
            Remove from this browser
          </Act>
        </div>
      </article>
      <p className='hint aside'>
        The key to this name is only in this browser and in the file you saved. With that file you can use the name on another device, and in the Mac app, where it can
        also have a page of its own.
      </p>
    </section>
  );
}
export const Forget = ({ me }: { me: Me }) => (
  <>
    <p>
      This deletes the key to <b>{me.name}</b> from this browser. With the file you saved, you can use it again here or in the Mac app. Without that file, nobody can
      bring it back. What you wrote stays up.
    </p>
    <Act className='primary' on='forget'>
      Remove my key
    </Act>
  </>
);

export function TakeBack({ cid }: { cid: string }) {
  const busy = useWriting((s) => s.sending === cid);
  return (
    <>
      <p>This asks the community to take your message down. People who kept a copy may still have it.</p>
      <button type='button' className='primary' disabled={busy} onClick={() => void takeBack(cid)}>
        {busy ? 'Deleting…' : 'Delete message'}
      </button>
    </>
  );
}

// A page can be anywhere, so its address is shown before it opens.
const pageOf = (text: string): URL | undefined => {
  const page = URL.canParse(text) ? new URL(text) : undefined;
  return page?.protocol === 'https:' ? page : undefined;
};
const isClosed = ({ type, text }: Asked) => type.startsWith('url/') && !pageOf(text);
function Question({ asked: { type, text }, at }: { asked: Asked; at: number }) {
  const page = type.startsWith('url/') ? pageOf(text) : undefined;
  const field = <input name={'answer-' + at} autoComplete='off' autoCapitalize='none' spellCheck={false} required maxLength={500} />;
  if (page)
    return (
      <>
        <p>
          It wants you to open a page at <b>{page.host}</b>, which will see your IP address{text.includes('12D3KooW') && ' and which key you write with'}. When you’re
          done there, come back and continue.
        </p>
        {bridge.desktop ? (
          <button type='button' className='secondary' onClick={() => void bridge.desktop?.openPage(text)}>
            {`Open ${page.host}`}
          </button>
        ) : (
          <a className='secondary' href={text} target='_blank' rel='noopener noreferrer'>
            {`Open ${page.host}`}
          </a>
        )}
      </>
    );
  if (isClosed({ type, text })) return <p className='error'>It wants you to open a page that this app can’t open safely. You can’t write here for now.</p>;
  if (type.startsWith('image/'))
    return (
      <label className='field'>
        <img src={`data:${type};base64,${text}`} alt='The question, as a picture' />
        Type what the picture shows
        {field}
      </label>
    );
  return (
    <label className='field'>
      <span className='asks'>{text}</span>
      {field}
    </label>
  );
}
export function Questions({ asked }: { asked: Asked[] }) {
  const [busy, setBusy] = useState(false);
  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    void reply(asked.map((_, i) => String(fields.get('answer-' + i) ?? '')));
  };
  return (
    <form className='questions' onSubmit={submit}>
      <p>The community asks {asked.length > 1 ? plural(asked.length, 'thing') : 'this'} before it takes your message.</p>
      {asked.map((one, i) => (
        <Question key={i} asked={one} at={i} />
      ))}
      {!asked.some(isClosed) && (
        <button className='primary' disabled={busy}>
          {busy ? 'Posting…' : 'Continue'}
        </button>
      )}
    </form>
  );
}
