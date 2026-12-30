import { useLayoutEffect, useRef, useState } from 'react';
import type { ComponentProps, FormEvent, MouseEvent, ReactNode } from 'react';
import { go } from '../actions.ts';
import { bytes, number } from '../lib/format.ts';
import { formatNames } from '../lib/formats.ts';
import { isBusy, isPublic, isShared, savedCopy } from '../lib/library.ts';
import type { Book, Library } from '../lib/library.ts';
import { bridge, finish, formKey, useApp } from '../store.ts';
import type { Dialog as Content } from '../store.ts';
import { closeDialog } from '../writing.ts';
import { Account, DropEarlier, Forget, LogOut, accountTitle } from './account.tsx';
import { Act } from './act.tsx';
import { AddDirectorySourceDialog, ImportSnapshotDialog, VoteSlotDialog } from './directories.tsx';
import { AddCollection, AddCommunity, ConnectionSettings, DropList } from './adding.tsx';
import { Fact } from './sources.tsx';
import { Icon } from './graphics.tsx';
import { OwnNode } from './own-node.tsx';
import { DeleteProfile } from './people.tsx';
import { ReportBook, ShareCollection, isAway } from './sharing.tsx';
import { Questions, TakeBack } from './talk.tsx';

// A click beside the dialog, and not one that only ends there after selecting some text.
export function useOutside(close?: () => void): Pick<ComponentProps<'dialog'>, 'onPointerDown' | 'onClick'> {
  const began = useRef(false);
  const isOutside = ({ target, currentTarget, clientX: x, clientY: y }: MouseEvent<HTMLDialogElement>) => {
    const { left, right, top, bottom } = currentTarget.getBoundingClientRect();
    return target === currentTarget && (x < left || x > right || y < top || y > bottom);
  };
  return {
    onPointerDown: (event) => {
      began.current = isOutside(event);
    },
    onClick: (event) => {
      if (began.current && isOutside(event)) close?.();
      began.current = false;
    },
  };
}
// `page` tells one content from the next, which starts at the top.
export function Dialog({
  open,
  page,
  onOutside,
  children,
  ...props
}: { open: boolean; page?: string; onOutside?: () => void; children: ReactNode } & ComponentProps<'dialog'>) {
  const outside = useOutside(onOutside);
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    if (open) dialog.current?.showModal();
    else dialog.current?.close();
  }, [open]);
  useLayoutEffect(() => {
    dialog.current?.scrollTo(0, 0);
  }, [open, page]);
  return (
    <dialog ref={dialog} {...outside} {...props}>
      {children}
    </dialog>
  );
}

function Proof({ book, source: key, library }: { book: Book; source: string; library: Library }) {
  const copy = savedCopy(library, book.id);
  if (isPublic(book))
    return (
      <>
        <p>{[book.title, book.year].filter(Boolean).join(' · ')}</p>
        <p className='hint'>
          {book.btih
            ? 'Every file is checked against the torrent ID below, so it doesn’t matter who sent it.'
            : 'This file comes straight from the site that publishes it.'}
          {!book.listed && ' The archive marks this as out of copyright in the United States. Other countries can differ.'}
        </p>
        <dl>
          {!book.listed && <Fact label='Archive.org item'>{book.item}</Fact>}
          {book.btih && <Fact label='BitTorrent ID'>{book.btih}</Fact>}
          {book.doi && <Fact label='DOI'>{book.doi}</Fact>}
          {!book.btih &&
            book.listed?.map(
              (item) =>
                item.url && (
                  <Fact key={item.format + '-url'} label={formatNames[item.format][0] + ' URL'}>
                    {item.url}
                  </Fact>
                ),
            )}
          {book.formats.map((format) => {
            const file = isPublic(copy) && copy.files?.[format];
            return (
              file && [
                <Fact key={format} label={formatNames[format][1]}>
                  {number(file.bytes) + ' bytes'}
                </Fact>,
                <Fact key={format + '-digest'} label='SHA-256'>
                  {file.sha256}
                </Fact>,
                <Fact key={format + '-origin'} label='Received'>
                  {book.btih
                    ? bytes(file.readers) + ' from other people' + (book.listed ? '' : `, ${bytes(file.archive)} from archive.org`)
                    : 'The site that publishes it'}
                </Fact>,
              ]
            );
          })}
        </dl>
      </>
    );
  const { sources } = copy && !isPublic(copy) ? copy : book;
  const source = sources.find((s) => s.key === key) ?? sources[0];
  return (
    <>
      <p>{`${book.title} · ${book.year} · Gutenberg #${book.pg}`}</p>
      <p className='verified-line'>
        <Icon name='verified' />
        Signed catalogue verified
      </p>
      <p className='hint'>
        The signature identifies the publisher. Check the key and edition independently. Downloaded files are checked against both torrent IDs and the file digest.
      </p>
      <dl>
        <Fact label='Source'>{source.name}</Fact>
        <Fact label='Publisher key'>{source.key}</Fact>
        <Fact label='Bitsocial post'>{source.post}</Fact>
        <Fact label='IPFS catalogue'>{source.cid}</Fact>
        <Fact label='Peer discovery'>{`Private BitTorrent DHT · ${source.routers.length} bootstrap nodes`}</Fact>
        <Fact label='BitTorrent v1'>{source.v1}</Fact>
        <Fact label='BitTorrent v2'>{source.v2}</Fact>
        <Fact label='File SHA-256'>{book.sha256}</Fact>
        <Fact label='File size'>{number(book.bytes) + ' bytes'}</Fact>
      </dl>
    </>
  );
}

function Share({ book }: { book: Book }) {
  const mac = useApp((s) => s.mac);
  return (
    <>
      {isPublic(book) ? (
        <p>
          Other people will be able to get <b>{book.title}</b> from you while this {mac ? 'app' : 'page'} is open. They can see your IP address, which shows roughly where
          you are, and so can the trackers that introduce you. A VPN shows them its own address instead. Sharing stops when you click Stop or{' '}
          {mac ? 'quit' : 'close the page'}.
        </p>
      ) : (
        <p>
          Share your copy of <b>{book.title}</b>
          {` (${book.year}) inside the private trial on this Mac. Sharing stops when you click Stop or quit.`}
        </p>
      )}
      <Act className='primary' on='share' value={book.id}>
        <Icon name='upload' />
        Start sharing
      </Act>
    </>
  );
}

const Remove = ({ book }: { book: Book }) => (
  <>
    <p>
      This deletes <b>{book.title}</b> from this browser. You can download it again while other people or archive.org offer it.
    </p>
    <Act className='primary' on='remove' value={book.item}>
      Remove file
    </Act>
  </>
);

const TrialRunning = ({ library }: { library: Library }) => (
  <>
    <p>Everything runs on this Mac. The first source has gone offline, and the others still have its files.</p>
    <p>Quit the app to end the trial. Files you downloaded stay on this Mac.</p>
    <details className='technical'>
      <summary>Technical details</summary>
      <dl>
        <Fact label='Community'>{library.title}</Fact>
        <Fact label='Community public key'>{library.directory}</Fact>
      </dl>
    </details>
  </>
);
function Connection({ library }: { library: Library }) {
  const [refused, setRefused] = useState(false);
  const connect = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const value = (name: string) => String(fields.get(name) ?? '').trim();
    if (await bridge.desktop?.connect(value('directory'), value('rpc'))) {
      finish({ kind: 'connection' });
      go('browse');
    } else setRefused(true);
  };
  return (
    <>
      {!library.connected && library.trial === 'idle' && (
        <>
          <p>Three sources start on this Mac, and the first one goes offline. Then you find a copy that survived and download it.</p>
          <Act className='primary trial-button' on='trial'>
            Start private trial
          </Act>
        </>
      )}
      <details className='technical' open={library.connected || library.trial !== 'idle' || undefined}>
        <summary>Use my own Bitsocial node</summary>
        <form id='connect' onSubmit={(event) => void connect(event)}>
          <label>
            Community public key
            <input
              id='directory'
              name='directory'
              required
              spellCheck={false}
              maxLength={128}
              autoComplete='off'
              placeholder='12D3KooW…'
              defaultValue={library.directory}
            />
          </label>
          <label>
            Address of your node, with its key
            <input id='rpc' name='rpc' required type='password' maxLength={320} placeholder='ws://127.0.0.1:port/key' autoComplete='off' />
          </label>
          <p className='hint'>The app forgets the address when you quit. Your searches stay on this Mac.</p>
          <p id='connect-error' className='error' hidden={!refused}>
            Check the community key, and that the address of your node starts with ws://127.0.0.1.
          </p>
          <button className='primary' disabled={isBusy(library) || library.status === 'syncing'}>
            Connect
          </button>
        </form>
      </details>
    </>
  );
}

function describe(content: Content, library: Library): { title: string; body: ReactNode } {
  if (content.kind === 'proof') return { title: 'Technical details', body: <Proof {...content} library={library} /> };
  if (content.kind === 'share') return { title: 'Share this file?', body: <Share {...content} /> };
  if (content.kind === 'add-collection') return { title: 'Add a source', body: <AddCollection key={content.address} address={content.address} library={library} /> };
  if (content.kind === 'add-community') return { title: 'Add a community', body: <AddCommunity library={library} /> };
  if (content.kind === 'me')
    return { title: accountTitle(content.step, library.me), body: <Account key='account' library={library} draft={content.draft} step={content.step} /> };
  if (content.kind === 'log-out') return { title: 'Log out?', body: library.me && <LogOut me={library.me} /> };
  if (content.kind === 'drop-earlier') return { title: 'Delete this key?', body: <DropEarlier earlier={content.earlier} /> };
  if (content.kind === 'forget') return { title: 'Remove your key?', body: library.me && <Forget me={library.me} /> };
  if (content.kind === 'asked') return { title: 'One more step', body: <Questions key={JSON.stringify(content.asked)} asked={content.asked} /> };
  if (content.kind === 'take-back')
    return { title: isShared(library, content.cid) ? 'Take this source down?' : 'Delete your message?', body: <TakeBack cid={content.cid} /> };
  if (content.kind === 'drop') return { title: 'Remove this source?', body: <DropList list={content.list} /> };
  if (content.kind === 'share-collection')
    return { title: isAway(content.list) ? 'Bring this source back' : 'Share this source', body: <ShareCollection list={content.list} library={library} /> };
  if (content.kind === 'report-listing') return { title: 'Report a problem', body: <ReportBook book={content.book} library={library} /> };
  if (content.kind === 'directory-source') return { title: 'Add a section list', body: <AddDirectorySourceDialog /> };
  if (content.kind === 'import-snapshot') return { title: 'Import a snapshot', body: <ImportSnapshotDialog sourceId={content.sourceId} /> };
  if (content.kind === 'vote-slot') return { title: 'Vote', body: <VoteSlotDialog sourceId={content.sourceId} code={content.code} library={library} /> };
  if (content.kind === 'connections') return { title: 'Connections', body: <ConnectionSettings /> };
  if (content.kind === 'own-node') return { title: 'Run your own profile', body: <OwnNode library={library} /> };
  if (content.kind === 'delete-profile') return { title: 'Delete your profile?', body: <DeleteProfile /> };
  if (content.kind === 'remove') return { title: 'Remove this file?', body: <Remove book={content.book} /> };
  if (content.kind === 'connection')
    return library.trial === 'ready'
      ? { title: 'Private trial', body: <TrialRunning library={library} /> }
      : { title: 'Private trial', body: <Connection library={library} /> };
  if (content.reason === 'app')
    return {
      title: 'No app for this format',
      body: (
        <p>{`Nothing on this Mac opens ${content.format ? formatNames[content.format][0] : 'these'} files. Show in Finder leads to the file, so you can choose an app yourself.`}</p>
      ),
    };
  if (content.reason === 'window')
    return { title: 'Couldn’t open this copy', body: <p>The browser didn’t open a new tab, or the saved file has changed. Save it as a file instead.</p> };
  return { title: 'Couldn’t open this copy', body: <p>The saved file is missing or has changed. Reopen the app and download it again.</p> };
}
// Leaving these by mistake would drop the message, or skip saving the key.
const isEasyToClose = (content: Content) => content.kind !== 'asked' && !(content.kind === 'me' && content.step === 'saved');
const idOf = (content: Content) => formKey(content) || content.kind;
export function Modal() {
  const content = useApp((s) => s.dialog);
  const kept = useApp((s) => s.kept);
  const library = useApp((s) => s.library);
  const isOpen = !!content && !!library;
  const open = content ? idOf(content) : '';
  // One that is opened again stays where it is, with what was typed in it.
  const isKept = kept.some((k) => idOf(k) === open);
  const all = content && !isKept ? [...kept, content] : kept.map((k) => (content && idOf(k) === open ? content : k));
  return (
    <Dialog
      id='modal'
      open={isOpen}
      page={isOpen ? describe(content, library).title : undefined}
      onClose={closeDialog}
      onOutside={content && isEasyToClose(content) ? closeDialog : undefined}
    >
      {library &&
        all.map((one) => {
          const { title, body } = describe(one, library);
          return (
            <div key={idOf(one)} className='modal-content' hidden={one !== content}>
              <header>
                <h2>{title}</h2>
                <Act className='icon' aria-label='Close' on='close'>
                  <Icon name='close' />
                </Act>
              </header>
              {body}
            </div>
          );
        })}
    </Dialog>
  );
}
