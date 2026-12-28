import { useLayoutEffect, useRef, useState } from 'react';
import type { ComponentProps, FormEvent, ReactNode } from 'react';
import { go } from '../actions.ts';
import { bytes, number } from '../lib/format.ts';
import { formatNames } from '../lib/formats.ts';
import { isBusy, isPublic, savedCopy } from '../lib/library.ts';
import type { Book, Library } from '../lib/library.ts';
import { bridge, commit, useApp } from '../store.ts';
import type { Dialog as Content } from '../store.ts';
import { giveUp } from '../writing.ts';
import { Act } from './act.tsx';
import { AddDirectorySourceDialog, CuratorPassDialog, ImportSnapshotDialog, VoteSlotDialog } from './directories.tsx';
import { AddIndexer, ConnectionSettings, DropList } from './indexing.tsx';
import { Fact } from './indexers.tsx';
import { Icon } from './graphics.tsx';
import { DeleteProfile } from './people.tsx';
import { CollectionDialog, ContinueListDialog, PublishListDialog, ReportListingDialog } from './publishing.tsx';
import { Forget, MakeName, Questions, TakeBack } from './talk.tsx';

// `page` tells one content from the next, which starts at the top.
export function Dialog({ open, page, children, ...props }: { open: boolean; page?: string; children: ReactNode } & ComponentProps<'dialog'>) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    if (open) dialog.current?.showModal();
    else dialog.current?.close();
  }, [open]);
  useLayoutEffect(() => {
    dialog.current?.scrollTo(0, 0);
  }, [open, page]);
  return (
    <dialog ref={dialog} {...props}>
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
            : 'Open-access file fetched directly over HTTPS from its listed publisher.'}
          {!book.listed && ' The archive marks this book as out of copyright in the United States. Other countries can differ.'}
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
                  {book.btih ? bytes(file.readers) + ' from readers' + (book.listed ? '' : `, ${bytes(file.archive)} from archive.org`) : 'Direct HTTPS open access'}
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
          Other readers will be able to get <b>{book.title}</b> from you while this {mac ? 'app' : 'page'} is open. They can see your IP address, which shows roughly
          where you are, and so can the trackers that introduce you. A VPN shows them its own address instead. Sharing stops when you click Stop or{' '}
          {mac ? 'quit' : 'close the page'}.
        </p>
      ) : (
        <p>
          Share your verified copy of <b>{book.title}</b>
          {` (${book.year}) with BitTorrent peers on this Mac. Sharing stops when you click Stop or quit.`}
        </p>
      )}
      <Act className='primary' on='share' value={book.id}>
        <Icon name='upload' />
        {isPublic(book) ? 'Start sharing' : 'Start seeding'}
      </Act>
    </>
  );
}

const Remove = ({ book }: { book: Book }) => (
  <>
    <p>
      This deletes <b>{book.title}</b> from this browser. You can download it again while readers or archive.org offer it.
    </p>
    <Act className='primary' on='remove' value={book.item}>
      Remove book
    </Act>
  </>
);

const TrialRunning = ({ library }: { library: Library }) => (
  <>
    <p>Temporary PKC, IPFS and BitTorrent peers are running on this Mac. The original indexer and its seed have stopped.</p>
    <p>Quit the app to shut down the trial. Downloaded books and saved catalogues stay on this Mac.</p>
    <dl>
      <Fact label='Directory'>{library.title}</Fact>
      <Fact label='Community public key'>{library.directory}</Fact>
    </dl>
  </>
);
function Connection({ library }: { library: Library }) {
  const [refused, setRefused] = useState(false);
  const connect = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const value = (name: string) => String(fields.get(name) ?? '').trim();
    if (await bridge.desktop?.connect(value('directory'), value('rpc'))) {
      commit({ dialog: null });
      go('browse');
    } else setRefused(true);
  };
  return (
    <>
      <p>Discover signed catalogues through a trusted local PKC node. Your search terms stay on this Mac.</p>
      <form id='connect' onSubmit={(event) => void connect(event)}>
        <label>
          Directory public key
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
          Local PKC RPC
          <input id='rpc' name='rpc' required type='password' maxLength={320} placeholder='ws://127.0.0.1:port/key' autoComplete='off' />
        </label>
        <p className='hint'>The credential lasts for this session. This build uses local BitTorrent peers.</p>
        <p id='connect-error' className='error' hidden={!refused}>
          Check the directory key and authenticated local WebSocket address.
        </p>
        <button className='primary' disabled={isBusy(library) || library.status === 'syncing'}>
          Connect and refresh
        </button>
      </form>
      {!library.connected && library.trial === 'idle' && (
        <Act className='secondary trial-button' on='trial'>
          Start private trial
        </Act>
      )}
    </>
  );
}

function describe(content: Content, library: Library): { title: string; body: ReactNode } {
  if (content.kind === 'proof') return { title: 'File details', body: <Proof {...content} library={library} /> };
  if (content.kind === 'share') return { title: isPublic(content.book) ? 'Share this book?' : 'Seed this book?', body: <Share {...content} /> };
  if (content.kind === 'add')
    return { title: content.talk ? 'Add a community' : 'Add an indexer', body: <AddIndexer address={content.address} talk={content.talk} library={library} /> };
  if (content.kind === 'me') {
    const { me } = library;
    return { title: me && !me.kept ? 'Keep your key safe' : 'Write under a name', body: <MakeName me={me} draft={content.draft} /> };
  }
  if (content.kind === 'forget') return { title: 'Remove your key?', body: library.me && <Forget me={library.me} /> };
  if (content.kind === 'asked') return { title: 'One more step', body: <Questions key={JSON.stringify(content.asked)} asked={content.asked} /> };
  if (content.kind === 'take-back') return { title: 'Delete your message?', body: <TakeBack cid={content.cid} /> };
  if (content.kind === 'drop') return { title: 'Remove this indexer?', body: <DropList list={content.list} /> };
  if (content.kind === 'continue') return { title: 'Continue this indexer', body: <ContinueListDialog list={content.list} library={library} /> };
  if (content.kind === 'publish') return { title: 'Publish a list', body: <PublishListDialog library={library} /> };
  if (content.kind === 'collection') return { title: 'Browse sharded collection', body: <CollectionDialog /> };
  if (content.kind === 'report-listing') return { title: 'Report this listing', body: <ReportListingDialog book={content.book} library={library} /> };
  if (content.kind === 'directory-source') return { title: 'Add directory source', body: <AddDirectorySourceDialog /> };
  if (content.kind === 'import-snapshot') return { title: 'Import BSIP-19 snapshot', body: <ImportSnapshotDialog sourceId={content.sourceId} /> };
  if (content.kind === 'curator-pass') return { title: 'Curator Pass (CPASS)', body: <CuratorPassDialog library={library} /> };
  if (content.kind === 'vote-slot')
    return { title: `Vote for /${content.code}/`, body: <VoteSlotDialog sourceId={content.sourceId} code={content.code} library={library} /> };
  if (content.kind === 'connections') return { title: 'Connections', body: <ConnectionSettings /> };
  if (content.kind === 'delete-profile') return { title: 'Delete your profile?', body: <DeleteProfile /> };
  if (content.kind === 'remove') return { title: 'Remove this book?', body: <Remove book={content.book} /> };
  if (content.kind === 'connection')
    return library.trial === 'ready'
      ? { title: 'Private trial', body: <TrialRunning library={library} /> }
      : { title: 'Bitsocial connection', body: <Connection library={library} /> };
  if (content.reason === 'app')
    return {
      title: 'No app for this format',
      body: (
        <p>{`Nothing on this Mac opens ${content.format ? formatNames[content.format][0] : 'these'} files. Show in Finder leads to the file, so you can choose an app yourself.`}</p>
      ),
    };
  if (content.reason === 'window')
    return { title: 'Couldn’t open this copy', body: <p>The browser didn’t open a new tab, or the saved file has changed. Save it as a file instead.</p> };
  return { title: 'Couldn’t open this copy', body: <p>The saved file is missing or its digest has changed. Reopen the app and download the book again.</p> };
}
export function Modal() {
  const content = useApp((s) => s.dialog);
  const library = useApp((s) => s.library);
  const { title, body } = content && library ? describe(content, library) : {};
  return (
    <Dialog
      id='modal'
      open={!!title}
      page={title}
      onClose={() => {
        if (content?.kind === 'asked') giveUp();
        commit({ dialog: null });
      }}
    >
      <div id='modal-content'>
        {title && (
          <>
            <header>
              <h2>{title}</h2>
              <Act className='icon' aria-label='Close' on='close'>
                <Icon name='close' />
              </Act>
            </header>
            {body}
          </>
        )}
      </div>
    </Dialog>
  );
}
