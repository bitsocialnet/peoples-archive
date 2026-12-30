// Sources that people share in communities: who shared each one, how many voted for it, what others say about it,
// and adding it. Votes and comments go to the post that shares the source.
import { useEffect, useMemo, useState } from 'react';
import type { SharedSource } from '../bridge.ts';
import { trackArchiveAction } from '../lib/analytics/index.ts';
import { day, number, plural, short } from '../lib/format.ts';
import type { Library } from '../lib/library.ts';
import { inOrder } from '../lib/shared.ts';
import type { SharedSort } from '../lib/shared.ts';
import { bridge } from '../store.ts';
import { useWriting, vote, voteKey } from '../writing.ts';
import { Act } from './act.tsx';
import { Badge, Icon } from './graphics.tsx';

const MAX_SOURCES = 64;

type Addable = { key: string; name: string };
export type Adding = { adding: string; problem: string; add: (source: Addable) => Promise<void> };
// Adding one, and why it didn’t work.
export function useAdding({ lists }: Library): Adding {
  const [adding, setAdding] = useState('');
  const [problem, setProblem] = useState('');
  const isFull = lists.length >= MAX_SOURCES;
  const add = async ({ key, name }: Addable) => {
    setAdding(key);
    setProblem('');
    const added = await bridge.add(key).catch(() => false);
    setAdding('');
    if (added) trackArchiveAction('source_added', { origin: 'community' });
    else
      setProblem(
        isFull
          ? `You have ${MAX_SOURCES} sources, which is the most the app can hold. Remove one first.`
          : `“${name}” can’t be reached right now. Its community may be offline, so try again later.`,
      );
  };
  return { adding, problem, add };
}

// There are only votes for a source. A bad one stays far down, and people say why below it.
function Upvote({ source: { cid, name, author, votes, voted, voting }, library }: { source: SharedSource; library: Library }) {
  const isSending = useWriting((s) => s.sending === voteKey(cid));
  const isBusy = useWriting((s) => !!s.sending);
  if (!voting || author === library.me?.key) return votes > 0 && <span>{plural(votes, 'vote')}</span>;
  // It shows at once, and goes back if the community doesn’t take it.
  const on = voted !== isSending;
  const shown = Math.max(0, votes + (isSending ? (on ? 1 : -1) : 0));
  return (
    <button
      type='button'
      className='upvote'
      aria-pressed={on}
      aria-label={`Vote for ${name}, ${plural(shown, 'vote')}`}
      title={on ? 'Take your vote back' : 'Vote for this source'}
      disabled={isBusy}
      onClick={() => void vote(cid, !voted)}
    >
      <Icon name='up' />
      {number(shown)}
    </button>
  );
}

type RowProps = { source: SharedSource; library: Library; adding: Adding; showCommunity?: boolean; isTopic?: boolean };
// With `isTopic` it stands above its own discussion, which has its name and description.
export function SharedRow({ source, library, adding: { adding, add }, showCommunity = true, isTopic = false }: RowProps) {
  const { key, cid, name, alias, about, count, author, timestamp, edited, replies, community, title } = source;
  const thread = `${community}/${cid}`;
  const problem = useWriting((s) => (s.problem?.key === voteKey(cid) ? s.problem.text : ''));
  return (
    <article className='collection' data-key={key}>
      <Badge name={name} id={key} />
      <div>
        {!isTopic && (
          <h3>
            <Act className='title' on='forum-thread' value={thread}>
              {name}
            </Act>
          </h3>
        )}
        {!isTopic && about && <p>{about}</p>}
        <p className='statusline'>
          <Upvote source={source} library={library} />
          <span>{plural(count, 'file')}</span>
          {!isTopic && (
            <Act className='link' on='forum-thread' value={thread} aria-label={replies ? `${plural(replies, 'comment')} on ${name}` : `Discuss ${name}`}>
              {replies ? plural(replies, 'comment') : 'Discuss'}
            </Act>
          )}
          {!isTopic && alias && (
            <Act className='link' on='person' value={author}>
              {`By ${alias}`}
            </Act>
          )}
          {showCommunity && (
            <Act className='link' on='forum-community' value={community}>
              {`In ${title || short(community)}`}
            </Act>
          )}
          <span>{edited ? `Updated ${day(edited)}` : day(timestamp)}</span>
        </p>
        {problem && (
          <p className='error' role='alert'>
            {problem}
          </p>
        )}
      </div>
      <div className='tools'>
        {library.lists.some((l) => l.key === key) ? (
          <span className='added'>
            <Icon name='check' />
            In Sources
          </span>
        ) : (
          <button type='button' className='secondary' disabled={!!adding} aria-label={'Add ' + name} onClick={() => void add(source)}>
            {adding === key ? 'Adding…' : 'Add'}
          </button>
        )}
      </div>
    </article>
  );
}

const PAGE = 20;
const MAX_COMMUNITIES = 24;
// Everything that people share in the communities that the Forum lists, and in those that the reader follows.
export function Discover({ library }: { library: Library }) {
  const [sort, setSort] = useState<SharedSort>('new');
  const [most, setMost] = useState(PAGE);
  const [looking, setLooking] = useState(true);
  const [away, setAway] = useState(0);
  const adding = useAdding(library);
  const { directories, rooms, shared } = library;
  // The first ones of every section come before the rest of any.
  const listed = directories.slots.flatMap(({ candidates, nominations }) =>
    [...candidates.map((c) => c.publicKey ?? c.address), ...nominations.map((n) => n.publicKey)].map((address, rank) => ({ address, rank })),
  );
  const addresses = [...new Set([...rooms.map((r) => r.key), ...listed.toSorted((a, b) => a.rank - b.rank).map((l) => l.address)])].slice(0, MAX_COMMUNITIES);
  const asked = addresses.join(' ');
  const look = async (communities: string[], again = false) => {
    setLooking(true);
    setAway(await bridge.discover(communities, again).catch(() => communities.length));
    setLooking(false);
  };
  useEffect(() => {
    let isHere = true;
    const communities = asked.split(' ').filter(Boolean);
    void bridge
      .discover(communities)
      .catch(() => communities.length)
      .then((n) => {
        if (!isHere) return;
        setAway(n);
        setLooking(false);
      });
    return () => {
      isHere = false;
    };
  }, [asked]);
  const sources = useMemo(() => inOrder(shared, sort), [shared, sort]);
  const isLooking = looking && addresses.length > 0;
  return (
    <section className='shared'>
      <div className='forum-controls'>
        <div className='forum-chips' role='group' aria-label='Order'>
          {(['new', 'top'] as const).map((order) => (
            <button key={order} type='button' className={sort === order ? 'chip active' : 'chip'} aria-pressed={sort === order} onClick={() => setSort(order)}>
              {order === 'new' ? 'New' : 'Top'}
            </button>
          ))}
        </div>
        {addresses.length > 0 && (
          <button type='button' className='quiet' disabled={isLooking} onClick={() => void look(addresses, true)}>
            <Icon name='refresh' />
            {isLooking ? 'Looking…' : 'Look again'}
          </button>
        )}
      </div>
      {isLooking && !sources.length && <progress aria-label='Looking for sources' />}
      {adding.problem && (
        <p className='error' role='alert'>
          {adding.problem}
        </p>
      )}
      {sources.slice(0, most).map((source) => (
        <SharedRow key={source.key} source={source} library={library} adding={adding} />
      ))}
      {sources.length > most && (
        <button type='button' className='quiet' onClick={() => setMost(most + PAGE)}>
          Show more
        </button>
      )}
      {!sources.length && !isLooking && (
        <div className='forum-note'>
          <h3>{addresses.length ? 'Nothing here yet' : 'No community is listed yet'}</h3>
          <p>
            {!addresses.length
              ? 'Sources show up here once the Forum lists communities, or once you follow one. If you know the address of a community, open it now.'
              : away >= addresses.length
                ? 'None of the communities answered. The people who run them may be offline, so look again later.'
                : 'Nobody has shared a source in these communities yet. You can be the first.'}
          </p>
          <div className='tools'>
            <Act className='secondary' on='add-community'>
              Open a community
            </Act>
          </div>
        </div>
      )}
      <p className='hint'>To share a source of your own, open the menu next to it in Your sources and choose Share with others. It takes a name, and no pass.</p>
    </section>
  );
}
