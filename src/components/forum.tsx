// People’s Archive Forum: competing community-run sections, live community browsing,
// flat discussions linked two-way with Archive files, and portable user identities.
import { useEffect, useMemo, useState } from 'react';
import type { FormEvent, SyntheticEvent } from 'react';
import type { DirectorySlotView } from '../../directories/registry.ts';
import type { Offer } from '../../indexers/following.ts';
import { bookAt } from '../../talk/about.ts';
import { MAX_TEXT } from '../../talk/messages.ts';
import { openForum } from '../actions.ts';
import type { Draft, Looked, Message, PublicBook, RoomInfo } from '../bridge.ts';
import { linkToCommunity, linkToThread } from '../lib/address.ts';
import type { ForumTab, ForumView } from '../lib/address.ts';
import { day, plural, short } from '../lib/format.ts';
import { byline, publicRow, subjectId, topicName } from '../lib/library.ts';
import type { Book, Library } from '../lib/library.ts';
import { bridge, useApp } from '../store.ts';
import { draftKey, send, useWriting, write } from '../writing.ts';
import { Act, Outside } from './act.tsx';
import { SlotCard, TechnicalSectionSettings, WinnerNotices } from './directories.tsx';
import { Badge, Cover, Icon } from './graphics.tsx';
import type { IconName } from './graphics.tsx';
import { IdentityPanel } from './people.tsx';
import { summary, writer } from './results.tsx';
import { roomName } from './talk.tsx';

type ThreadSummary = {
  cid: string;
  community: string;
  communityTitle: string;
  root: Message;
  posts: Message[];
  replies: number;
  lastTimestamp: number;
  lastAuthor: string;
  about: string[];
  book?: Book;
};

type ThreadSort = 'active' | 'newest' | 'replies';

const sectionIcons: Record<string, IconName> = {
  books: 'books',
  research: 'research',
  music: 'music',
  film: 'film',
  images: 'images',
  software: 'software',
  sources: 'layers',
  preservation: 'verified',
  requests: 'flag',
  meta: 'talk',
};

const iconForSection = (code: string, kind?: string): IconName =>
  sectionIcons[code] ??
  (kind === 'paper' ? 'research' : kind === 'audio' ? 'music' : kind === 'video' ? 'film' : kind === 'image' ? 'images' : kind === 'software' ? 'software' : 'talk');

function knownBookFor(ids: readonly string[], library: Library): Book | undefined {
  if (!ids.length) return undefined;
  const all: Book[] = [...library.rows, ...library.talked, ...library.saved];
  return all.find((book) => ids.includes(subjectId(book)));
}

function groupThreads(messages: readonly Message[], rooms: readonly RoomInfo[], library: Library, fallbackCommunityTitle?: string): ThreadSummary[] {
  const byThread = new Map<string, Message[]>();
  for (const m of messages) {
    const key = `${m.community}\0${m.thread}`;
    const list = byThread.get(key);
    if (list) list.push(m);
    else byThread.set(key, [m]);
  }
  const roomTitle = new Map(rooms.map((r) => [r.key, roomName(r)]));
  const summaries: ThreadSummary[] = [];
  for (const posts of byThread.values()) {
    const sorted = [...posts].sort((a, b) => a.timestamp - b.timestamp);
    const root = sorted.find((m) => m.cid === m.thread) ?? sorted[0];
    const last = sorted.at(-1) ?? root;
    const about = [...new Set(sorted.flatMap((m) => m.about))];
    summaries.push({
      cid: root.thread,
      community: root.community,
      communityTitle: roomTitle.get(root.community) ?? fallbackCommunityTitle ?? short(root.community),
      root,
      posts: sorted,
      replies: Math.max(0, sorted.length - 1),
      lastTimestamp: last.timestamp,
      lastAuthor: writer(last),
      about,
      book: knownBookFor(about, library),
    });
  }
  return summaries;
}

function sortThreads(threads: readonly ThreadSummary[], sort: ThreadSort): ThreadSummary[] {
  return [...threads].sort((a, b) => {
    if (sort === 'newest') return b.root.timestamp - a.root.timestamp;
    if (sort === 'replies') return b.replies - a.replies || b.lastTimestamp - a.lastTimestamp;
    return b.lastTimestamp - a.lastTimestamp;
  });
}

// Inline text renderer that auto-links citations to known files in the reader's Sources.
function LinkedText({ text, library }: { text: string; library: Library }) {
  return text.split(/(https?:\/\/[^\s<>"]*[^\s<>".,!?)])/g).map((part, i) => {
    if (i % 2 === 0) return part;
    const edition = /^https:\/\/www\.gutenberg\.org\/ebooks\/([1-9]\d{0,8})$/.exec(part)?.[1];
    const id = edition ? 'gutenberg:' + edition : bookAt(part);
    const label = edition ? 'Gutenberg #' + edition : part;
    const book = id ? knownBookFor([id], library) : undefined;
    if (!book) return label;
    return (
      <Act key={i} className='link' on='about' value={book.id}>
        {edition ? label : book.title}
      </Act>
    );
  });
}

// Native Archive File Card embedded in Forum discussions and thread views.
function FileCard({ book, compact = false }: { book: Book; compact?: boolean }) {
  return (
    <div className={compact ? 'forum-file-chip' : 'forum-file-card'}>
      <Act className='jacket' on='about' value={book.id} aria-label={`Open ${book.title} in Archive`}>
        <Cover book={book} />
      </Act>
      <div className='forum-file-meta'>
        <Act className='link forum-file-title' on='about' value={book.id}>
          {book.title}
        </Act>
        {byline(book) && <span className='hint'>{byline(book)}</span>}
      </div>
      {!compact && (
        <Act className='secondary' on='about' value={book.id}>
          Open in Archive
        </Act>
      )}
    </div>
  );
}

// File attachment autocomplete for creating a file-linked Forum topic.
function AttachFilePicker({ library, selected, onSelect }: { library: Library; selected: Book | null; onSelect: (book: Book | null) => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<Book[]>([]);

  const trimmed = query.trim();
  const activeQuery = open && trimmed.length >= 2 ? trimmed : '';

  useEffect(() => {
    if (!activeQuery) return undefined;
    let cancelled = false;
    const timer = setTimeout(() => {
      void bridge
        .search({ text: activeQuery, language: '', period: '', author: '', format: '', kind: '', list: '', order: 'used', offset: 0 })
        .then((res) => {
          if (cancelled || !res) return;
          setMatches(res.rows.slice(0, 6).map((row: PublicBook) => publicRow(row, library.lists)));
        })
        .catch(() => {});
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [activeQuery, library.lists]);

  const shownMatches = activeQuery ? matches : [];

  if (selected) {
    return (
      <div className='forum-attached'>
        <FileCard book={selected} compact />
        <button type='button' className='link' onClick={() => onSelect(null)}>
          Remove link
        </button>
      </div>
    );
  }
  if (!open) {
    return (
      <button type='button' className='quiet' onClick={() => setOpen(true)}>
        <Icon name='book' />
        Link a file from your archive (optional)
      </button>
    );
  }
  return (
    <div className='forum-attach-box'>
      <div className='forum-attach-row'>
        <input
          type='search'
          value={query}
          maxLength={120}
          autoComplete='off'
          placeholder='Search your archive by title or author…'
          onChange={({ target }) => setQuery(target.value)}
        />
        <button
          type='button'
          className='link'
          onClick={() => {
            setOpen(false);
            setQuery('');
          }}
        >
          Cancel
        </button>
      </div>
      {shownMatches.length > 0 && (
        <ul className='forum-attach-results'>
          {shownMatches.map((book) => (
            <li key={book.id}>
              <button
                type='button'
                className='quiet'
                onClick={() => {
                  onSelect(book);
                  setOpen(false);
                  setQuery('');
                }}
              >
                <strong>{book.title}</strong>
                {byline(book) && <span className='hint'>{byline(book)}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Composer for starting a new Forum discussion (general or file-linked).
function NewTopicForm({ library, communityKey, onDone }: { library: Library; communityKey?: string; onDone: () => void }) {
  const mac = useApp((s) => s.mac);
  const { rooms, me } = library;
  const [selectedRoom, setSelectedRoom] = useState(communityKey ?? rooms[0]?.key ?? '');
  const room = rooms.find((r) => r.key === (communityKey ?? selectedRoom)) ?? rooms[0];
  const [title, setTitle] = useState('');
  const [flair, setFlair] = useState('');
  const [link, setLink] = useState('');
  const [attached, setAttached] = useState<Book | null>(null);

  const key = draftKey({ community: room?.key ?? '', about: attached ? subjectId(attached) : '' });
  const text = useWriting((s) => s.drafts[key] ?? '');
  const busy = useWriting((s) => s.sending === key);
  const problem = useWriting((s) => (s.problem?.key === key ? s.problem.text : ''));

  if (!room) {
    return (
      <div className='forum-note'>
        <p>Follow a community first so you have somewhere to post.</p>
        <Act className='secondary' on='add-community'>
          Add a community
        </Act>
      </div>
    );
  }
  if (mac && !me) {
    return (
      <div className='forum-note'>
        <p>
          To start a discussion,{' '}
          <button type='button' className='link' onClick={() => openForum({ tab: 'profile' })}>
            make a profile first
          </button>
          .
        </p>
      </div>
    );
  }

  const allowedFlairs = room.flairs ?? [];
  const chosenFlair = allowedFlairs.includes(flair) ? flair : room.requireFlair ? (allowedFlairs[0] ?? '') : '';

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const about = attached ? subjectId(attached) : undefined;
    const finalTitle = title.trim() || (attached ? attached.title + (byline(attached) ? ` (${byline(attached)})` : '') : '');
    if (!finalTitle || !text.trim()) return;
    const draft: Draft = {
      community: room.key,
      ...(about && { about }),
      title: finalTitle,
      text,
      ...(chosenFlair && { flair: chosenFlair }),
      ...(!about && link.trim() && { link: link.trim() }),
    };
    await send(draft);
    if (!(key in useWriting.getState().drafts)) {
      setTitle('');
      setLink('');
      setAttached(null);
      onDone();
    }
  };

  return (
    <form className='forum-composer' onSubmit={(event) => void submit(event)}>
      <div className='forum-composer-head'>
        <h3>Start a discussion</h3>
        <button type='button' className='link' onClick={onDone}>
          Close
        </button>
      </div>
      {!communityKey && rooms.length > 1 && (
        <label className='field'>
          Community
          <select value={room.key} onChange={({ target }) => setSelectedRoom(target.value)}>
            {rooms.map((r) => (
              <option key={r.key} value={r.key}>
                {roomName(r)}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className='field'>
        Title
        <input
          name='title'
          required
          maxLength={240}
          value={title}
          disabled={busy}
          autoComplete='off'
          placeholder={attached ? `Discussion about ${attached.title}` : 'Give the topic a clear title'}
          onChange={({ target }) => setTitle(target.value)}
        />
      </label>
      {allowedFlairs.length > 0 && (
        <label className='field'>
          Label{room.requireFlair ? '' : ' (optional)'}
          <select value={chosenFlair} required={room.requireFlair} onChange={({ target }) => setFlair(target.value)}>
            {!room.requireFlair && <option value=''>No label</option>}
            {allowedFlairs.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className='field'>
        Message
        <textarea
          name='body'
          rows={5}
          required
          maxLength={MAX_TEXT}
          value={text}
          disabled={busy}
          placeholder='Share notes, requests, edition fixes, or preservation details…'
          onChange={({ target }) => write(key, target.value)}
        />
      </label>
      <div className='forum-attach-wrap'>
        <AttachFilePicker library={library} selected={attached} onSelect={setAttached} />
      </div>
      {!attached && (
        <label className='field'>
          Reference link (optional, https://)
          <input
            type='url'
            name='link'
            maxLength={500}
            value={link}
            disabled={busy}
            autoComplete='off'
            placeholder='https://…'
            onChange={({ target }) => setLink(target.value)}
          />
        </label>
      )}
      <p className='hint'>{`Public${me?.kept ? `, as ${me.name},` : ''} in ${roomName(room)}. The computers that carry it there see your IP address.`}</p>
      {room.notes.map((note) => (
        <p key={note} className='hint note'>
          {note}
        </p>
      ))}
      {room.rules.length > 0 && (
        <details>
          <summary>Community rules</summary>
          <ol>
            {room.rules.map((rule, i) => (
              <li key={i}>{rule}</li>
            ))}
          </ol>
        </details>
      )}
      {problem && (
        <p className='error' role='alert'>
          {problem}
        </p>
      )}
      <div className='tools'>
        <button className='primary' disabled={busy || !title.trim() || !text.trim()}>
          {busy ? 'Posting…' : 'Post publicly'}
        </button>
        <button type='button' className='quiet' onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  );
}

// Filterable, sortable thread list shared by Latest, Section, and Community views.
function ThreadList({
  threads,
  showCommunity = true,
  emptyText,
  flairs: declaredFlairs = [],
}: {
  threads: ThreadSummary[];
  showCommunity?: boolean;
  emptyText: string;
  flairs?: string[];
}) {
  const [sort, setSort] = useState<ThreadSort>('active');
  const [filterText, setFilterText] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | 'linked' | 'general'>('all');
  const [flairFilter, setFlairFilter] = useState('');

  const availableFlairs = useMemo(() => {
    const found = new Set<string>(declaredFlairs);
    for (const t of threads) if (t.root.flair) found.add(t.root.flair);
    return [...found];
  }, [declaredFlairs, threads]);

  const visible = useMemo(() => {
    const needle = filterText.trim().toLowerCase();
    return sortThreads(
      threads.filter((t) => {
        if (kindFilter === 'linked' && !t.about.length) return false;
        if (kindFilter === 'general' && t.about.length > 0) return false;
        if (flairFilter && t.root.flair !== flairFilter) return false;
        if (!needle) return true;
        return (
          t.root.title.toLowerCase().includes(needle) ||
          t.root.text.toLowerCase().includes(needle) ||
          t.communityTitle.toLowerCase().includes(needle) ||
          (t.book?.title.toLowerCase().includes(needle) ?? false) ||
          writer(t.root).toLowerCase().includes(needle)
        );
      }),
      sort,
    );
  }, [threads, sort, filterText, kindFilter, flairFilter]);

  if (!threads.length) return <p className='hint forum-empty'>{emptyText}</p>;

  return (
    <div className='forum-threads-wrap'>
      <div className='forum-controls'>
        <div className='forum-chips' role='group' aria-label='Filter discussions'>
          {(['all', 'linked', 'general'] as const).map((k) => (
            <button key={k} type='button' className={kindFilter === k ? 'chip active' : 'chip'} onClick={() => setKindFilter(k)}>
              {k === 'all' ? 'All' : k === 'linked' ? 'Linked to files' : 'General'}
            </button>
          ))}
          {availableFlairs.map((item) => (
            <button key={item} type='button' className={flairFilter === item ? 'chip active' : 'chip'} onClick={() => setFlairFilter(flairFilter === item ? '' : item)}>
              {item}
            </button>
          ))}
        </div>
        <div className='forum-controls-right'>
          <input
            type='search'
            className='forum-filter-input'
            value={filterText}
            maxLength={100}
            aria-label='Filter topics'
            placeholder='Filter topics…'
            onChange={({ target }) => setFilterText(target.value)}
          />
          <label className='sort'>
            <select aria-label='Sort discussions' value={sort} onChange={({ target }) => setSort(target.value as ThreadSort)}>
              <option value='active'>Active</option>
              <option value='newest'>Newest</option>
              <option value='replies'>Most replies</option>
            </select>
            <span data-icon='down'>
              <Icon name='down' />
            </span>
          </label>
        </div>
      </div>

      {!visible.length ? (
        <p className='hint forum-empty'>No discussions match that filter.</p>
      ) : (
        <ul className='forum-thread-list'>
          {visible.map((thread) => (
            <li key={`${thread.community}:${thread.cid}`} className='forum-thread-row'>
              <div className='forum-thread-main'>
                <div className='forum-thread-heading'>
                  <button type='button' className='forum-thread-title' onClick={() => openForum({ tab: 'communities', community: thread.community, thread: thread.cid })}>
                    {thread.root.title || thread.book?.title || 'Untitled discussion'}
                  </button>
                  {thread.root.flair && <span className='forum-flair'>{thread.root.flair}</span>}
                </div>
                {thread.root.text && <p className='forum-thread-excerpt'>{summary(thread.root)}</p>}
                {thread.book && <FileCard book={thread.book} compact />}
                <p className='forum-thread-meta'>
                  <span>{writer(thread.root)}</span>
                  {showCommunity && (
                    <button type='button' className='link' onClick={() => openForum({ tab: 'communities', community: thread.community })}>
                      {thread.communityTitle}
                    </button>
                  )}
                  <time>{day(thread.lastTimestamp)}</time>
                </p>
              </div>
              <div className='forum-thread-stats'>
                <strong>{thread.replies}</strong>
                <span>{thread.replies === 1 ? 'reply' : 'replies'}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Flat Discourse-style thread view with canonical link, Archive File Card, and reply form.
function ThreadView({
  communityKey,
  threadCid,
  library,
  liveOffer,
  onJoin,
}: {
  communityKey: string;
  threadCid: string;
  library: Library;
  liveOffer?: Offer;
  onJoin: () => Promise<void>;
}) {
  const mac = useApp((s) => s.mac);
  const [copied, setCopied] = useState(false);
  const [replyTarget, setReplyTarget] = useState<Message | null>(null);

  const room = library.rooms.find((r) => r.key === communityKey);
  const resolvedKey = room?.key ?? liveOffer?.key ?? communityKey;
  const communityTitle = room ? roomName(room) : liveOffer?.title || short(communityKey);
  const joined = library.rooms.some((r) => r.key === resolvedKey);

  const liveTopics = liveOffer?.topics;
  const posts = useMemo(() => {
    const sourcePosts = joined ? library.topics : (liveTopics ?? []);
    return sourcePosts.filter((m) => m.community === resolvedKey && m.thread === threadCid).sort((a, b) => a.timestamp - b.timestamp);
  }, [joined, library.topics, liveTopics, resolvedKey, threadCid]);
  const root = posts.find((m) => m.cid === threadCid) ?? posts[0];
  const byCid = new Map(posts.map((p) => [p.cid, p]));
  const about = [...new Set(posts.flatMap((m) => m.about))];
  const linkedBook = knownBookFor(about, library);

  const replyParent = replyTarget ?? root;
  const replyDraftKey = replyParent ? draftKey({ community: resolvedKey, about: replyParent.about[0] ?? '', parent: replyParent.cid }) : '';
  const replyText = useWriting((s) => (replyDraftKey ? (s.drafts[replyDraftKey] ?? '') : ''));
  const sending = useWriting((s) => !!replyDraftKey && s.sending === replyDraftKey);
  const problem = useWriting((s) => (replyDraftKey && s.problem?.key === replyDraftKey ? s.problem.text : ''));

  const postReply = async (event: SyntheticEvent) => {
    event.preventDefault();
    if (!replyParent || !replyText.trim()) return;
    await send({
      community: resolvedKey,
      ...(replyParent.about[0] && { about: replyParent.about[0] }),
      title: root?.title ?? '',
      text: replyText,
      parent: replyParent.cid,
    });
    if (!(replyDraftKey in useWriting.getState().drafts)) setReplyTarget(null);
  };

  const copyCanonical = () => {
    const url = linkToThread(resolvedKey, threadCid);
    void navigator.clipboard?.writeText(url).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
    <section className='forum-thread-view'>
      <nav className='forum-breadcrumb' aria-label='Breadcrumb'>
        <button type='button' className='link' onClick={() => openForum({ tab: 'communities', community: resolvedKey })}>
          <Icon name='back' />
          {communityTitle}
        </button>
      </nav>

      {!root ? (
        <div className='forum-note'>
          <p>This discussion hasn’t loaded yet, or the community no longer lists it on its recent pages.</p>
          <button type='button' className='secondary' onClick={() => openForum({ tab: 'communities', community: resolvedKey })}>
            Back to {communityTitle}
          </button>
        </div>
      ) : (
        <>
          <header className='forum-thread-header'>
            <div className='forum-thread-heading'>
              <h2>{root.title || linkedBook?.title || 'Discussion'}</h2>
              {root.flair && <span className='forum-flair'>{root.flair}</span>}
            </div>
            <div className='tools'>
              <button type='button' className='quiet' onClick={copyCanonical}>
                <Icon name='copy' />
                {copied ? 'Link copied' : 'Copy link'}
              </button>
              {root.link && !linkedBook && (
                <Outside className='quiet' to={root.link}>
                  <Icon name='globe' />
                  Open link
                </Outside>
              )}
            </div>
          </header>

          {linkedBook && <FileCard book={linkedBook} />}

          <ol className='forum-posts'>
            {posts.map((m, idx) => {
              const parentPost = m.parent ? byCid.get(m.parent) : undefined;
              const isTwin = posts.some((x) => x.author !== m.author && writer(x) === writer(m));
              const canWrite = joined && !m.waiting && (!mac || !!library.me);
              return (
                <li key={m.cid} className={idx === 0 ? 'forum-post opening' : 'forum-post'}>
                  <Badge name={writer(m)} id={m.author} round />
                  <div className='forum-post-body'>
                    <p className='by'>
                      <b title={'Key: ' + m.author}>{writer(m)}</b>
                      {m.mine ? <span className='you'>You</span> : isTwin && <code title={'Key: ' + m.author}>{'…' + m.author.slice(-6)}</code>}
                      <time>{day(m.timestamp)}</time>
                    </p>
                    {parentPost && parentPost.cid !== root.cid && <p className='to'>{`Replying to ${writer(parentPost)}`}</p>}
                    {m.text && (
                      <p className='words'>
                        <LinkedText text={m.text} library={library} />
                      </p>
                    )}
                    {m.waiting && (
                      <p className='hint'>
                        {m.waiting === 'approval' ? 'Waiting for a moderator to approve it.' : 'Sent. Others see it once the community publishes it.'}
                      </p>
                    )}
                    {canWrite && (
                      <p className='tools'>
                        <button type='button' className='link' onClick={() => setReplyTarget(m)}>
                          Reply
                        </button>
                        {m.mine && library.me?.kept && (
                          <Act className='link' on='ask-take-back' value={m.cid}>
                            Delete
                          </Act>
                        )}
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>

          {!joined ? (
            <div className='forum-note'>
              <p>Follow {communityTitle} to reply to this discussion and keep seeing new posts.</p>
              <button type='button' className='primary' onClick={() => void onJoin()}>
                Follow {communityTitle}
              </button>
            </div>
          ) : mac && !library.me ? (
            <div className='forum-note'>
              <p>
                To reply,{' '}
                <button type='button' className='link' onClick={() => openForum({ tab: 'profile' })}>
                  make a profile first
                </button>
                .
              </p>
            </div>
          ) : (
            <form className='compose forum-reply-form' onSubmit={(event) => void postReply(event)}>
              <div className='forum-reply-head'>
                <label htmlFor='forum-reply-box'>{replyTarget && replyTarget.cid !== root.cid ? `Replying to ${writer(replyTarget)}` : 'Add a reply'}</label>
                {replyTarget && replyTarget.cid !== root.cid && (
                  <button type='button' className='link' onClick={() => setReplyTarget(null)}>
                    Reply to topic instead
                  </button>
                )}
              </div>
              <textarea
                id='forum-reply-box'
                rows={4}
                maxLength={MAX_TEXT}
                value={replyText}
                disabled={sending}
                placeholder='Write your reply…'
                onChange={({ target }) => write(replyDraftKey, target.value)}
              />
              <p className='hint'>
                {`Public${library.me?.kept ? `, as ${library.me.name},` : ''} in ${communityTitle}. The computers that carry it there see your IP address.`}
              </p>
              {problem && (
                <p className='error' role='alert'>
                  {problem}
                </p>
              )}
              <div className='tools'>
                <button className='primary' disabled={sending || !replyText.trim()}>
                  {sending ? 'Posting…' : 'Post reply'}
                </button>
              </div>
            </form>
          )}
        </>
      )}
    </section>
  );
}

// Live community view (`#forum/c/<address>` and `#forum/c/<address>/t/<cid>`).
function CommunityView({ address, threadCid, library }: { address: string; threadCid?: string; library: Library }) {
  const [live, setLive] = useState<{ address: string; result: Looked | 'loading' } | null>(null);
  const [composing, setComposing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [addingKey, setAddingKey] = useState('');

  const localRoom = library.rooms.find((r) => r.key === address);
  const liveOffer = live?.address === address && typeof live.result === 'object' && 'key' in live.result ? live.result : undefined;
  const resolvedKey = localRoom?.key ?? liveOffer?.key ?? address;
  const joinedRoom = library.rooms.find((r) => r.key === resolvedKey);
  const loading = (!localRoom && live?.address !== address) || (live?.address === address && live.result === 'loading');
  const loadError = live?.address === address && typeof live.result === 'object' && 'reason' in live.result ? live.result.reason : '';

  const fetchCommunity = (target: string) => {
    setLive({ address: target, result: 'loading' });
    void bridge
      .look(target)
      .then((result) => setLive({ address: target, result }))
      .catch(() => setLive({ address: target, result: { reason: 'worker' } }));
  };

  useEffect(() => {
    if (localRoom) return undefined;
    let cancelled = false;
    void bridge
      .look(address)
      .then((result) => {
        if (!cancelled) setLive({ address, result });
      })
      .catch(() => {
        if (!cancelled) setLive({ address, result: { reason: 'worker' } });
      });
    return () => {
      cancelled = true;
    };
  }, [address, localRoom]);

  const joinHere = async () => {
    if (!liveOffer) {
      const found = await bridge.look(address).catch((): Looked => ({ reason: 'worker' }));
      setLive({ address, result: found });
      if ('key' in found) await bridge.join(found.key);
      return;
    }
    await bridge.join(liveOffer.key);
  };

  if (threadCid) {
    return <ThreadView communityKey={resolvedKey} threadCid={threadCid} library={library} liveOffer={liveOffer} onJoin={joinHere} />;
  }

  const title = joinedRoom ? roomName(joinedRoom) : liveOffer?.title || short(address);
  const description = joinedRoom?.description || liveOffer?.description || '';
  const rules = joinedRoom?.rules ?? liveOffer?.fit.rules ?? [];
  const flairs = joinedRoom?.flairs ?? liveOffer?.flairs ?? [];
  const posts = joinedRoom ? library.topics.filter((m) => m.community === joinedRoom.key) : (liveOffer?.topics ?? []);
  const threads = groupThreads(posts, library.rooms, library, title);

  const errorText: Record<string, string> = {
    address: 'That isn’t a community address. It ends in .bso, or starts with 12D3KooW.',
    name: 'The servers that look up .bso names didn’t agree. Try again in a moment.',
    unknown: 'No community has that name.',
    timeout: 'This community didn’t answer. Its host may be offline, so try again later.',
    worker: 'Could not reach the network. Check your connection and try again.',
  };

  return (
    <section className='forum-community-view'>
      <nav className='forum-breadcrumb' aria-label='Breadcrumb'>
        <button type='button' className='link' onClick={() => openForum({ tab: 'communities' })}>
          <Icon name='back' />
          All communities
        </button>
      </nav>

      <header className='forum-community-head'>
        <Badge name={title} id={resolvedKey} />
        <div className='forum-community-info'>
          <h2>{title}</h2>
          <p className='hint'>
            <code title={resolvedKey}>{address === resolvedKey ? short(resolvedKey) : address}</code>
            {joinedRoom?.at ? ` · Last checked ${day(joinedRoom.at)}` : ''}
            {joinedRoom?.listed ? ' · Also provides a Source' : ''}
          </p>
          {description && <p className='forum-community-desc'>{description}</p>}
        </div>
        <div className='tools'>
          {joinedRoom ? (
            <>
              <button type='button' className='primary' onClick={() => setComposing(!composing)}>
                <Icon name='plus' />
                New topic
              </button>
              <button type='button' className='quiet' disabled={loading} onClick={() => fetchCommunity(address)}>
                <Icon name='refresh' />
                {loading ? 'Checking…' : 'Refresh'}
              </button>
              {!joinedRoom.listed && (
                <Act className='quiet' on='leave' value={joinedRoom.key}>
                  Unfollow
                </Act>
              )}
            </>
          ) : (
            liveOffer && (
              <button type='button' className='primary' onClick={() => void joinHere()}>
                Follow community
              </button>
            )
          )}
          <button
            type='button'
            className='quiet'
            onClick={() => {
              void navigator.clipboard?.writeText(linkToCommunity(address)).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              });
            }}
          >
            <Icon name='copy' />
            {copied ? 'Copied' : 'Copy link'}
          </button>
        </div>
      </header>

      {loading && <progress aria-label='Loading community' />}
      {loadError && (
        <p className='error' role='alert'>
          {errorText[loadError] ?? errorText.worker}
        </p>
      )}

      {rules.length > 0 && (
        <details className='forum-rules'>
          <summary>Community rules ({rules.length})</summary>
          <ol>
            {rules.map((rule, i) => (
              <li key={i}>{rule}</li>
            ))}
          </ol>
        </details>
      )}

      {liveOffer && liveOffer.lists.length > 0 && (
        <section className='forum-shared-sources'>
          <h3>Sources shared in this community</h3>
          <ul>
            {liveOffer.lists.map((item) => {
              const hasIt = library.lists.some((l) => l.key === item.key);
              return (
                <li key={item.key}>
                  <div>
                    <strong>{item.name}</strong>
                    {item.about && <span className='hint'> — {item.about}</span>}
                    <small>{`${plural(item.count, 'file')} · ${day(item.timestamp)}`}</small>
                  </div>
                  {hasIt ? (
                    <span className='added'>
                      <Icon name='check' />
                      In Sources
                    </span>
                  ) : (
                    <button
                      type='button'
                      className='secondary'
                      disabled={addingKey === item.key}
                      onClick={() => {
                        setAddingKey(item.key);
                        void bridge.add(item.key).finally(() => setAddingKey(''));
                      }}
                    >
                      {addingKey === item.key ? 'Adding…' : 'Add to Sources'}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {composing && joinedRoom && <NewTopicForm library={library} communityKey={joinedRoom.key} onDone={() => setComposing(false)} />}

      <ThreadList
        threads={threads}
        showCommunity={false}
        flairs={flairs}
        emptyText={
          loading
            ? 'Loading discussions from peers…'
            : joinedRoom
              ? 'No discussions here yet. Start the first topic above.'
              : 'No discussions found on this community’s recent pages yet.'
        }
      />
    </section>
  );
}

// Section detail view (`#forum/s/<code>`).
function SectionDetail({ code, library }: { code: string; library: Library }) {
  const { slots, pass } = library.directories;
  const slot = slots.find((s) => s.code === code);
  const [composing, setComposing] = useState(false);

  if (!slot) {
    return (
      <section className='forum-section-detail'>
        <button type='button' className='link' onClick={() => openForum({ tab: 'sections' })}>
          <Icon name='back' />
          All sections
        </button>
        <p className='hint'>No section named /{code}/ is loaded right now.</p>
      </section>
    );
  }

  const candidateKeys = new Set(slot.candidates.flatMap((c) => [c.address, ...(c.publicKey ? [c.publicKey] : [])]));
  const matchingRooms = library.rooms.filter((r) => candidateKeys.has(r.key));
  const sectionPosts = matchingRooms.length ? library.topics.filter((m) => matchingRooms.some((r) => r.key === m.community)) : [];
  const threads = groupThreads(sectionPosts, library.rooms, library);
  const hasCandidates = slot.candidates.length + slot.nominations.length > 0;
  const primaryRoom = matchingRooms[0];

  return (
    <section className='forum-section-detail'>
      <nav className='forum-breadcrumb' aria-label='Breadcrumb'>
        <button type='button' className='link' onClick={() => openForum({ tab: 'sections' })}>
          <Icon name='back' />
          All sections
        </button>
        <span className='forum-code-badge'>/{slot.code}/</span>
      </nav>

      <header className='forum-section-head'>
        <div className='forum-section-title'>
          <Icon name={iconForSection(slot.code, slot.kind)} />
          <div>
            <h2>{topicName(slot.title)}</h2>
            {slot.description && <p>{slot.description}</p>}
          </div>
        </div>
        {primaryRoom && (
          <button type='button' className='primary' onClick={() => setComposing(!composing)}>
            <Icon name='plus' />
            New topic
          </button>
        )}
      </header>

      {slot.rules.length > 0 && (
        <details className='forum-rules'>
          <summary>Section guidelines ({slot.rules.length})</summary>
          <ol>
            {slot.rules.map((rule) => (
              <li key={rule}>{rule}</li>
            ))}
          </ol>
        </details>
      )}

      {hasCandidates ? (
        <div className='forum-competing'>
          <SlotCard slot={slot} hasPass={!!pass.contract} openable={false} hideHeading />
        </div>
      ) : (
        <div className='forum-open-call'>
          <h3>Open for communities</h3>
          <p>
            No community holds /{slot.code}/ yet. Anyone can run an independent Bitsocial community for {topicName(slot.title).toLowerCase()} and compete for this section
            without asking permission from a central owner.
          </p>
          <div className='tools'>
            <button type='button' className='secondary' onClick={() => openForum({ tab: 'communities' })}>
              Open a community by address
            </button>
            <Act className='link' on='route' value='about'>
              How competing sections work
            </Act>
          </div>
        </div>
      )}

      {composing && primaryRoom && <NewTopicForm library={library} communityKey={primaryRoom.key} onDone={() => setComposing(false)} />}

      <section className='forum-section-threads'>
        <h3>Discussions</h3>
        {!primaryRoom && slot.winner && (
          <div className='forum-note'>
            <p>
              <strong>{slot.winner.address}</strong> leads /{slot.code}/. Open it to browse its discussions or follow it here.
            </p>
            <button type='button' className='secondary' onClick={() => openForum({ tab: 'communities', community: slot.winner!.address })}>
              Open {slot.winner.address}
            </button>
          </div>
        )}
        <ThreadList
          threads={threads}
          showCommunity={matchingRooms.length > 1}
          emptyText={
            primaryRoom
              ? `No discussions loaded from ${roomName(primaryRoom)} yet. Start the first topic above.`
              : hasCandidates
                ? 'Open one of the competing communities above to browse and join its discussions.'
                : 'Once a community leads this section, its discussions will appear here.'
          }
        />
      </section>
    </section>
  );
}

// Section index row in the Forum home table.
function SectionRow({ slot }: { slot: DirectorySlotView }) {
  const count = slot.candidates.length + slot.nominations.length;
  const leader = slot.winner?.address ?? slot.nominations[0]?.name ?? (slot.nominations[0] ? short(slot.nominations[0].publicKey) : '');
  const flairs = slot.suggestedFlairs ?? [];
  return (
    <li className='forum-section-row topic-card' data-code={slot.code}>
      <button type='button' className='forum-section-link' onClick={() => openForum({ tab: 'sections', section: slot.code })}>
        <span className='forum-section-icon'>
          <Icon name={iconForSection(slot.code, slot.kind)} />
        </span>
        <span className='forum-section-copy'>
          <span className='forum-section-name'>
            <strong>{topicName(slot.title)}</strong>
            <span className='forum-code'>/{slot.code}/</span>
          </span>
          {slot.description && <span className='forum-section-desc'>{slot.description}</span>}
          {flairs.length > 0 && (
            <span className='forum-section-tags'>
              {flairs.slice(0, 4).map((tag) => (
                <span key={tag} className='forum-tag'>
                  {tag}
                </span>
              ))}
            </span>
          )}
        </span>
        <span className='forum-section-status'>
          {leader ? (
            <>
              <b>{leader}</b>
              <small>{plural(count, 'community')}</small>
            </>
          ) : (
            <small className='open'>Open for communities</small>
          )}
        </span>
      </button>
    </li>
  );
}

function SectionsHome({ library }: { library: Library }) {
  const { slots } = library.directories;
  const media = slots.filter((s) => s.sourceId === 'built-in' && s.group === 'media');
  const mission = slots.filter((s) => s.sourceId === 'built-in' && s.group === 'mission');
  const custom = slots.filter((s) => s.sourceId !== 'built-in' || (!s.group && !media.includes(s) && !mission.includes(s)));
  const recent = useMemo(() => sortThreads(groupThreads(library.topics, library.rooms, library), 'active').slice(0, 6), [library]);

  return (
    <div className='forum-sections'>
      {media.length > 0 && (
        <section className='forum-group'>
          <h2>By kind of file</h2>
          <ul className='forum-section-list'>
            {media.map((slot) => (
              <SectionRow key={`${slot.sourceId}:${slot.code}`} slot={slot} />
            ))}
          </ul>
        </section>
      )}
      {mission.length > 0 && (
        <section className='forum-group'>
          <h2>Archive and preservation</h2>
          <ul className='forum-section-list'>
            {mission.map((slot) => (
              <SectionRow key={`${slot.sourceId}:${slot.code}`} slot={slot} />
            ))}
          </ul>
        </section>
      )}
      {custom.length > 0 && (
        <section className='forum-group'>
          <h2>Added section lists</h2>
          <ul className='forum-section-list'>
            {custom.map((slot) => (
              <SectionRow key={`${slot.sourceId}:${slot.code}`} slot={slot} />
            ))}
          </ul>
        </section>
      )}

      {recent.length > 0 && (
        <section className='forum-group'>
          <div className='forum-group-head'>
            <h2>Recent discussions</h2>
            <button type='button' className='link' onClick={() => openForum({ tab: 'latest' })}>
              See all
            </button>
          </div>
          <ThreadList threads={recent} emptyText='' />
        </section>
      )}

      <TechnicalSectionSettings library={library} />
    </div>
  );
}

// Communities tab: open any `.bso` / `12D3KooW` community live + manage followed rooms.
function CommunitiesTab({ library }: { library: Library }) {
  const [address, setAddress] = useState('');
  const [checking, setChecking] = useState(false);

  const openAddress = (event: FormEvent) => {
    event.preventDefault();
    const clean = address.trim();
    if (!clean) return;
    openForum({ tab: 'communities', community: clean });
  };

  const countByRoom = useMemo(() => {
    const map = new Map<string, number>();
    for (const thread of groupThreads(library.topics, library.rooms, library)) {
      map.set(thread.community, 1 + (map.get(thread.community) ?? 0));
    }
    return map;
  }, [library]);

  return (
    <div className='forum-communities'>
      <section className='forum-open-bar'>
        <h2>Open any community</h2>
        <p className='hint'>Enter a community’s address to browse its discussions and shared sources before deciding whether to follow it.</p>
        <form className='look' onSubmit={openAddress}>
          <label>
            Community address
            <input
              name='community'
              required
              spellCheck={false}
              autoCapitalize='none'
              autoComplete='off'
              maxLength={160}
              placeholder='name.bso or 12D3KooW…'
              value={address}
              onChange={({ target }) => setAddress(target.value)}
            />
          </label>
          <button className='primary'>Open</button>
        </form>
      </section>

      <section className='lately' id='rooms'>
        <div className='forum-group-head'>
          <h2>Communities you follow</h2>
          <div className='tools'>
            <Act className='secondary' on='add-community'>
              Add a community
            </Act>
            {library.rooms.length > 0 && (
              <button
                type='button'
                className='quiet'
                disabled={checking}
                onClick={() => {
                  setChecking(true);
                  void bridge.listen().finally(() => setChecking(false));
                }}
              >
                <Icon name='refresh' />
                {checking ? 'Checking…' : 'Check for new posts'}
              </button>
            )}
          </div>
        </div>
        {!library.rooms.length ? (
          <p className='hint'>
            You aren’t following any communities yet. Open one by address above, or add a community from its Sources. Discussions in communities you follow appear in
            Latest and on each file’s page.
          </p>
        ) : (
          <ul className='rooms'>
            {library.rooms.map((room) => {
              const topicsCount = countByRoom.get(room.key) ?? 0;
              return (
                <li key={room.key}>
                  <Badge name={roomName(room)} id={room.key} />
                  <div>
                    <h3 title={room.key}>
                      <button type='button' className='link' onClick={() => openForum({ tab: 'communities', community: room.key })}>
                        {roomName(room)}
                      </button>
                    </h3>
                    {room.description && <p className='forum-room-desc'>{room.description}</p>}
                    <p className='hint'>
                      {`${plural(topicsCount, 'topic')} · ${room.at ? `Last checked ${day(room.at)}` : 'Not checked yet'}`}
                      {room.listed && ' · Provides a Source'}
                    </p>
                  </div>
                  <div className='inline-tools'>
                    <button type='button' className='secondary' onClick={() => openForum({ tab: 'communities', community: room.key })}>
                      Open
                    </button>
                    {!room.listed && (
                      <Act className='link' on='leave' value={room.key} aria-label={'Remove ' + roomName(room)}>
                        Remove
                      </Act>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

// Latest tab: all discussions across followed communities + quick topic composer.
function LatestTab({ library }: { library: Library }) {
  const [composing, setComposing] = useState(false);
  const threads = useMemo(() => groupThreads(library.topics, library.rooms, library), [library]);

  return (
    <div className='forum-latest'>
      {library.rooms.length > 0 && (
        <div className='forum-latest-head'>
          <p className='hint'>Discussions from every community you follow. The app reads whole communities, so none learns which files you open.</p>
          <button type='button' className='primary' onClick={() => setComposing(!composing)}>
            <Icon name='plus' />
            New topic
          </button>
        </div>
      )}
      {composing && <NewTopicForm library={library} onDone={() => setComposing(false)} />}
      {!library.rooms.length ? (
        <div className='forum-open-call'>
          <h3>Join a community to fill your feed</h3>
          <p>
            Discussions live in independent Bitsocial communities rather than on one central server. Open a community by address or browse the Forum sections to follow
            one.
          </p>
          <div className='tools'>
            <button type='button' className='primary' onClick={() => openForum({ tab: 'communities' })}>
              Open a community
            </button>
            <button type='button' className='secondary' onClick={() => openForum({ tab: 'sections' })}>
              Browse sections
            </button>
          </div>
        </div>
      ) : (
        <ThreadList threads={threads} emptyText='No discussions in your followed communities yet. Start the first topic above.' />
      )}
    </div>
  );
}

export function ForumPage({ library, view }: { library: Library; view: ForumView }) {
  const [checking, setChecking] = useState(false);
  const { slots, checking: checkingVotes } = library.directories;
  const threadCount = useMemo(() => groupThreads(library.topics, library.rooms, library).length, [library]);
  const hasAnyVotes = slots.some((s) => s.candidates.length || s.nominations.length);

  const tabs: { id: ForumTab; label: string; count?: number }[] = [
    { id: 'sections', label: 'Sections', count: slots.length },
    { id: 'latest', label: 'Latest', count: threadCount || undefined },
    { id: 'communities', label: 'Communities', count: library.rooms.length || undefined },
    { id: 'profile', label: 'Your identity' },
  ];

  const switchTab = (tab: ForumTab) => {
    if (tab === 'sections') openForum({ tab: 'sections' });
    else if (tab === 'latest') openForum({ tab: 'latest' });
    else if (tab === 'communities') openForum({ tab: 'communities' });
    else openForum({ tab: 'profile' });
  };

  return (
    <div className='page forum-page'>
      <header className='forum-head'>
        <div className='forum-head-top'>
          <div>
            <h1>Forum</h1>
            <p>Independent communities competing by topic, with no global owner. Discuss editions, coordinate preservation, and share new sources.</p>
          </div>
          <div className='tools'>
            <Act className='secondary' on='add-community'>
              <Icon name='plus' />
              Add community
            </Act>
            {library.rooms.length > 0 && (
              <button
                type='button'
                className='quiet'
                disabled={checking}
                onClick={() => {
                  setChecking(true);
                  void bridge.listen().finally(() => setChecking(false));
                }}
              >
                <Icon name='refresh' />
                {checking ? 'Checking…' : 'Refresh'}
              </button>
            )}
            {hasAnyVotes && (
              <button type='button' className='quiet' disabled={checkingVotes} onClick={() => void bridge.directories.refresh(true)}>
                <Icon name='vote' />
                {checkingVotes ? 'Checking votes…' : 'Check votes'}
              </button>
            )}
          </div>
        </div>
        <nav className='forum-tabs' aria-label='Forum views'>
          {tabs.map((tab) => (
            <button key={tab.id} type='button' className='forum-tab' aria-current={view.tab === tab.id ? 'page' : undefined} onClick={() => switchTab(tab.id)}>
              <span>{tab.label}</span>
              {tab.count !== undefined && <small>{tab.count}</small>}
            </button>
          ))}
        </nav>
      </header>

      <WinnerNotices slots={slots} />

      {view.tab === 'sections' && (view.section ? <SectionDetail code={view.section} library={library} /> : <SectionsHome library={library} />)}
      {view.tab === 'latest' && <LatestTab library={library} />}
      {view.tab === 'communities' &&
        (view.community ? <CommunityView address={view.community} threadCid={view.thread} library={library} /> : <CommunitiesTab library={library} />)}
      {view.tab === 'profile' && <IdentityPanel library={library} initialPerson={view.person} />}
    </div>
  );
}
