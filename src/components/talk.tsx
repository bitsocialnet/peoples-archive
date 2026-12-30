// What readers say about a book, and writing about it.
import { useState } from 'react';
import type { SyntheticEvent } from 'react';
import { bookAt } from '../../talk/about.ts';
import { MAX_TEXT } from '../../talk/messages.ts';
import type { Asked, Draft, Message, RoomInfo } from '../bridge.ts';
import { day, plural, short } from '../lib/format.ts';
import { nounOf } from '../lib/kinds.ts';
import { byline, isPublic, isShared, kindAs, messagesOn, subjectId } from '../lib/library.ts';
import type { Book, Library } from '../lib/library.ts';
import { bridge, useApp } from '../store.ts';
import type { Shown } from '../store.ts';
import { draftKey, reply, send, takeBack, useWriting, write } from '../writing.ts';
import { Act } from './act.tsx';
import { Badge } from './graphics.tsx';
import { writer } from './results.tsx';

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

// Their name leads to their profile.
export const Author = ({ message: m }: { message: Message }) => (
  <Act className='link name' on='person' value={m.author} title={'Key: ' + m.author}>
    {writer(m)}
  </Act>
);
// `isTwin` is whether somebody else here writes under the same name.
type PostProps = { message: Message; under: boolean; isTwin: boolean; book: Book; library: Library };
function Post({ message: m, under, isTwin, book, library }: PostProps) {
  const [replying, setReplying] = useState(false);
  const { rooms, me } = library;
  const canWrite = isPublic(book) && !m.waiting && rooms.some((room) => room.key === m.community);
  const problem = useWriting((s) => (s.problem?.key === m.cid && !replying ? s.problem.text : ''));
  return (
    <li className={under ? 'reply' : undefined}>
      <Badge name={writer(m)} id={m.author} round />
      <div>
        <p className='by'>
          <Author message={m} />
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
            <Act className='link' on='forum-thread' value={`${m.community}/${m.thread}`}>
              Open in Forum
            </Act>
            {m.mine && me?.kept && (
              <Act className='link' on='ask-take-back' value={m.cid}>
                Delete
              </Act>
            )}
          </p>
        )}
        {!canWrite && isPublic(book) && (
          <p className='tools'>
            <Act className='link' on='forum-thread' value={`${m.community}/${m.thread}`}>
              Open in Forum
            </Act>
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
  const { library, messages } = shown;
  const { connected, title, rooms } = library;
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
        ) : (
          <Compose key={book.id} book={book} library={library} />
        ))}
    </section>
  );
}

export function TakeBack({ cid }: { cid: string }) {
  const busy = useWriting((s) => s.sending === cid);
  const isSource = useApp((s) => !!s.library && isShared(s.library, cid));
  return (
    <>
      <p>
        {isSource
          ? 'This asks the community to take your source down, with its votes and comments. People who added it lose its files from their search.'
          : 'This asks the community to take your message down. People who kept a copy may still have it.'}
      </p>
      <button type='button' className='primary' disabled={busy} onClick={() => void takeBack(cid)}>
        {busy ? 'Deleting…' : isSource ? 'Take it down' : 'Delete message'}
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
