// Sharing a collection in a community, bringing one back that went offline, and
// telling whoever shared a book that something is wrong with it.
import { useState } from 'react';
import type { FormEvent } from 'react';
import { BUILT_IN } from '../../catalogue/format.ts';
import { isPlace } from '../../indexers/post.ts';
import { count as countOf } from '../lib/kinds.ts';
import { holds } from '../lib/library.ts';
import type { Library, List, PublicRow } from '../lib/library.ts';
import { issues } from '../lib/project.ts';
import { bridge, commit, useApp } from '../store.ts';
import { runSigned } from '../writing.ts';
import { Act } from './act.tsx';
import { Icon } from './graphics.tsx';
import { roomName } from './talk.tsx';

const failures: Record<string, string> = {
  address: 'That isn’t a community address. It ends in .bso, or starts with 12D3KooW.',
  incomplete: 'This collection is still loading. Wait until it’s done, then try again.',
  missing: 'None of this collection has loaded yet, so there is nothing to share.',
  hosting: 'This collection is too big for one message. Put a copy of it on any website, then paste the address of that copy below.',
  'mirror-mismatch': 'The copy at that address isn’t this collection. Download a new copy, put it there, and try again.',
  place: 'The address of a copy starts with https:// and ends with a slash.',
  busy: 'Another message is still on its way. Try again when it’s done.',
  timeout: 'The community didn’t answer in time. Try again in a few minutes.',
  stopped: 'Nothing was shared.',
};
const explain = (reason: string) => failures[reason] ?? 'It wasn’t sent. Check your internet connection and try again.';
const refusal = (said: string) => `The community didn’t take it${said ? `: “${said}”` : '.'}`;

// Whatever others can see is signed with the reader's own key.
const NeedName = ({ mac }: { mac: boolean }) => (
  <>
    <p>Others see who shared it, so you need a name first. It takes a minute, with no email and no account.</p>
    <Act className='primary' on={mac ? 'community' : 'make-name'}>
      {mac ? 'Make a profile' : 'Make a name'}
    </Act>
  </>
);

export const isAway = ({ status, from, directUrl }: List): boolean => (status === 'network' || status === 'gone') && !!(from ?? directUrl);

export function ShareCollection({ list, library }: { list: List; library: Library }) {
  const mac = useApp((s) => s.mac);
  const { rooms, me } = library;
  const before = list.from?.community ?? '';
  const known =
    rooms.some((room) => room.key === before) || !before
      ? rooms.map((room) => ({ key: room.key, name: roomName(room) }))
      : [{ key: before, name: list.from?.title || before }, ...rooms.map((room) => ({ key: room.key, name: roomName(room) }))];
  const [where, setWhere] = useState(before || known[0]?.key || '');
  const [places, setPlaces] = useState(list.from?.at.filter((p) => p.startsWith('https:')).join('\n') ?? '');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [needsCopy, setNeedsCopy] = useState(false);
  const [done, setDone] = useState<{ cid: string; waiting: boolean }>();
  const back = isAway(list);

  if (!me?.kept) return <NeedName mac={mac} />;
  if (done)
    return (
      <>
        <p>
          {done.waiting
            ? 'It’s on its way. A moderator may have to approve it before others see it.'
            : 'Anyone who opens that community can now add it. Keep the app open for a few minutes, so others can fetch it.'}
        </p>
        <Act className='primary' on='close'>
          Done
        </Act>
        <details className='technical'>
          <summary>Technical details</summary>
          <dl>
            <dt>Bitsocial post</dt>
            <dd>{done.cid}</dd>
          </dl>
        </details>
      </>
    );

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const typed = (name: string) => String(fields.get(name) ?? '').trim();
    const at = places.split(/\s+/).filter(Boolean);
    if (at.some((place) => !isPlace(place))) return setProblem(failures.place);
    setBusy(true);
    setProblem('');
    const said = await runSigned('continue:' + list.key, () =>
      bridge.continueList({ key: list.key, community: where || typed('address'), name: typed('name'), about: typed('about'), at, pinIpfs: mac && fields.has('pin') }),
    );
    setBusy(false);
    if ('cid' in said) setDone(said);
    else if ('refused' in said) setProblem(refusal(said.refused));
    else if ('reason' in said) {
      setProblem(explain(said.reason));
      setNeedsCopy(!!said.needsHosting || said.reason === 'hosting' || said.reason === 'mirror-mismatch');
    }
    return undefined;
  };
  return (
    <form className='found' onSubmit={(event) => void submit(event)}>
      <p>
        {back
          ? `Whoever shared these ${countOf(list.count, holds(list))} is gone, but this device still has the collection. Share it again and others can keep using it.`
          : `Everyone in the community can add these ${countOf(list.count, holds(list))} to their own search. It’s public, under your name.`}
      </p>
      <label className='field'>
        Name
        <input name='name' required maxLength={60} defaultValue={list.name} autoComplete='off' />
      </label>
      <label className='field'>
        What’s in it
        <input name='about' maxLength={300} defaultValue={list.about} autoComplete='off' placeholder='For example: early comics, all out of copyright' />
      </label>
      {known.length > 0 && (
        <label className='field'>
          Share it in
          <select value={where} onChange={({ target }) => setWhere(target.value)}>
            {known.map(({ key, name }) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
            <option value=''>Another community</option>
          </select>
        </label>
      )}
      {!where && (
        <label className='field'>
          Community address
          <input name='address' required maxLength={120} spellCheck={false} autoCapitalize='none' autoComplete='off' placeholder='name.bso' />
        </label>
      )}
      {problem && (
        <p className='error' role='alert'>
          {problem}
        </p>
      )}
      <details className='technical' open={needsCopy || undefined}>
        <summary>Large collections</summary>
        <p className='hint'>About 170 files fit in one message. For more, put a copy on any website. The app checks that it’s the same collection.</p>
        <button type='button' className='secondary' onClick={(event) => void saveCopy(list, event.currentTarget.form)}>
          <Icon name='download' />
          Download a copy
        </button>
        <label className='field'>
          Addresses of copies, one per line
          <textarea rows={2} spellCheck={false} placeholder='https://example.org/my-books/' value={places} onChange={({ target }) => setPlaces(target.value)} />
        </label>
        {mac && (
          <label className='checkline'>
            <input type='checkbox' name='pin' defaultChecked />
            <span>If you run IPFS on this Mac, keep a copy there</span>
          </label>
        )}
      </details>
      <button className='primary' disabled={busy}>
        {busy ? 'Sharing…' : back ? 'Bring it back' : 'Share collection'}
      </button>
    </form>
  );
}
// With the name that is typed now, so the copy matches what is shared.
async function saveCopy({ key }: List, form: HTMLFormElement | null): Promise<void> {
  const fields = new FormData(form ?? undefined);
  await bridge.mirrorList(key, { name: String(fields.get('name') ?? '').trim(), about: String(fields.get('about') ?? '').trim() }).catch(() => {});
}

const REASONS = ['The title, author or year is wrong', 'The file is broken or unreadable', 'It may still be in copyright', 'It’s a duplicate or spam', 'Something else'];

export function ReportBook({ book, library }: { book: PublicRow; library: Library }) {
  const mac = useApp((s) => s.mac);
  const lists = library.lists.filter((l) => (book.lists ?? [book.list ?? BUILT_IN]).includes(l.key));
  const communityLists = lists.filter((l) => l.from);
  const [listKey, setListKey] = useState(communityLists[0]?.key ?? '');
  const [reason, setReason] = useState(REASONS[0]);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  const hasKey = !!library.me?.kept;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!listKey) return;
    setBusy(true);
    setError('');
    const res = await runSigned('report:' + book.item, () => bridge.reportListing({ listKey, bookId: book.item, title: book.title, reason, details: details.trim() }));
    setBusy(false);
    if ('cid' in res) setSent(true);
    else if ('refused' in res) setError(refusal(res.refused));
    else if ('reason' in res) setError(explain(res.reason));
  };

  const ours = lists.find((l) => !l.local && !l.directUrl);
  if (!communityLists.length && !ours) {
    const [list] = lists;
    return (
      <>
        <p>
          <b>{book.title}</b>{' '}
          {!list
            ? 'came from a collection that isn’t here any more.'
            : list.directUrl
              ? `comes from “${list.name}”, at ${new URL(list.directUrl).hostname}. Only the people who run that site can correct it.`
              : `is in “${list.name}”, which only you have. If something is wrong, remove that collection and add the file again.`}
        </p>
        <Act className='primary' on='close'>
          Done
        </Act>
      </>
    );
  }
  if (!communityLists.length) {
    return (
      <>
        <p>
          <b>{book.title}</b> comes from the {ours?.name} collection. If its date or copyright is wrong, tell us, and the next version of the collection leaves it out.
        </p>
        <Act className='primary' on='open-source-url' value={issues}>
          Tell us on GitHub
        </Act>
      </>
    );
  }
  if (sent) {
    return (
      <>
        <p>Your report is in the community where this collection was shared. Whoever shared it and the moderators can now correct it.</p>
        <Act className='primary' on='close'>
          Done
        </Act>
      </>
    );
  }
  return (
    <>
      <p>
        This goes to whoever shared <b>{book.title}</b> and to the moderators of their community. It’s public.
      </p>
      {!hasKey ? (
        <NeedName mac={mac} />
      ) : (
        <form className='connections' onSubmit={(e) => void submit(e)}>
          {communityLists.length > 1 && (
            <label>
              Collection
              <select value={listKey} onChange={({ target }) => setListKey(target.value)}>
                {communityLists.map((l) => (
                  <option key={l.key} value={l.key}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            What’s wrong?
            <select value={reason} onChange={({ target }) => setReason(target.value)}>
              {REASONS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </label>
          <label>
            Anything that helps
            <textarea rows={3} value={details} onChange={({ target }) => setDetails(target.value)} placeholder='For example: the title page says 1831' />
          </label>
          {error && (
            <p className='error' role='alert'>
              {error}
            </p>
          )}
          <div className='tools'>
            <button className='primary' disabled={busy}>
              {busy ? 'Sending report…' : 'Send report'}
            </button>
            <button type='button' className='quiet' onClick={() => commit({ dialog: null })}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </>
  );
}
