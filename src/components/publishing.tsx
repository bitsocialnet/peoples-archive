// In-app indexer publishing, one-click mirror/takeover ("Continue list"), and
// listing-report dialogs. Works in both the Mac app and browsers.
import { useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { endings, formatNames as allFormats, isDoi, isOpenUrl, validBook } from '../../catalogue/format.ts';
import type { Book, Format } from '../../catalogue/format.ts';
import { importDoab } from '../../catalogue/importers/doab.ts';
import { importGutenbergCsv } from '../../catalogue/importers/gutenberg.ts';
import { importArxivAtom, importOpenAlex } from '../../catalogue/importers/openalex.ts';
import { importOpds } from '../../catalogue/importers/opds.ts';
import { language as normalizeLanguage, title as normalizeTitle } from '../../catalogue/text.ts';
import { isPlace } from '../../indexers/post.ts';
import { bytes, plural, short } from '../lib/format.ts';
import { formatNames } from '../lib/formats.ts';
import type { InspectedCollection } from '../../indexers/lists.ts';
import type { Library, List, PublicRow } from '../lib/library.ts';
import { openTorrent, pathIn } from '../lib/torrent.ts';
import type { Torrent } from '../lib/torrent.ts';
import { bridge, commit, useApp } from '../store.ts';
import { runSigned } from '../writing.ts';
import { Act } from './act.tsx';
import { Icon } from './graphics.tsx';

const formatOfPath = (path: string): Format | undefined =>
  allFormats.find((f) => f !== 'daisy' && path.toLowerCase().endsWith(endings[f])) ?? (path.toLowerCase().endsWith('_daisy.zip') ? 'daisy' : undefined);

function booksFromBrowserTorrent(torrent: Torrent): Book[] {
  const editions = new Map<string, { format: Format; path: string; bytes: number }[]>();
  for (const file of torrent.files) {
    const path = pathIn(torrent, file);
    const format = formatOfPath(path);
    if (!format) continue;
    const stem = path.slice(0, -endings[format].length);
    const cur = editions.get(stem) ?? [];
    if (!cur.some((f) => f.format === format)) editions.set(stem, [...cur, { format, path, bytes: file.bytes }]);
  }
  const books: Book[] = [];
  for (const [stem, listed] of [...editions].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const leaf = (stem.split('/').at(-1) ?? stem).replaceAll('_', ' ');
    const [, before, yearText = ''] = /^(.*?)\s*[([](1[4-9]\d\d|20\d\d)[)\]]\s*$/.exec(leaf) ?? [undefined, leaf];
    const [by, ...rest] = before.split(/\s+[-–—]\s+/);
    const book: Book = {
      id: editions.size > 1 ? `${torrent.btih}.${books.length + 1}` : torrent.btih,
      title: normalizeTitle(rest.join(' - ') || by),
      author: rest.length ? by.trim().slice(0, 200) : '',
      volume: '',
      year: Number(yearText) || 0,
      language: '',
      btih: torrent.btih,
      formats: listed.map((f) => f.format),
      files: listed,
    };
    if (validBook(book)) books.push(book);
  }
  return books;
}

function parseOpenAccessText(text: string): { books: Book[]; skipped: number } {
  const trimmed = text.trimStart();
  if (trimmed.startsWith('<')) return /arxiv\.org\/abs\//i.test(trimmed) ? importArxivAtom(trimmed) : importOpds(trimmed);
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    if (trimmed.includes('"publications"')) return importOpds(trimmed);
    if (trimmed.includes('"open_access"')) return importOpenAlex(trimmed);
    return importDoab(trimmed);
  }
  return trimmed.slice(0, 300).toLowerCase().includes('text#') ? importGutenbergCsv(trimmed) : importDoab(trimmed);
}

function explainFailure(reason: string): string {
  if (reason === 'address') return 'Enter a valid community address (12D3KooW… or name.bso).';
  if (reason === 'incomplete') return 'Some parts of this list have not finished loading yet. Wait until the list is ready, then try again.';
  if (reason === 'missing') return 'No cached parts were found for this list yet. Wait for it to load first.';
  if (reason === 'hosting') return 'This list is too large for a single post. Host a mirror folder and paste its https://…/ URL below, or enable IPFS pinning on Mac.';
  if (reason === 'mirror-mismatch')
    return 'The mirror URL does not serve this exact manifest yet. Save the updated mirror folder and upload it first, or enable IPFS pinning on Mac.';
  if (reason === 'place') return 'Each mirror address must start with https:// and end with /, or start with ipfs:.';
  if (reason === 'busy') return 'Another post is already being sent. Wait for it to finish.';
  if (reason === 'timeout') return 'The community didn’t answer in time. Try again in a moment.';
  if (reason === 'stopped') return 'Publishing cancelled.';
  return 'Couldn’t publish right now. Check your connection and try again.';
}

function NeedKey({ mac }: { mac: boolean }) {
  return (
    <div className='fit' data-kind='unknown'>
      <p>
        <strong>You need a signing key first.</strong>{' '}
        {mac ? 'Create a profile under People so your Mac can sign indexer announcements.' : 'Create and save a browser key before publishing a list.'}
      </p>
      <div className='inline-tools'>
        {mac ? (
          <Act className='secondary' on='people'>
            Open People
          </Act>
        ) : (
          <Act className='secondary' on='make-name'>
            Make a key
          </Act>
        )}
      </div>
    </div>
  );
}

// One-click takeover / republish of an existing (or offline) indexer from verified cache.
export function ContinueListDialog({ list, library }: { list: List; library: Library }) {
  const mac = useApp((s) => s.mac);
  const [name, setName] = useState(list.name);
  const [about, setAbout] = useState(list.about);
  const [community, setCommunity] = useState(list.from?.community ?? library.rooms[0]?.key ?? '');
  const [mirrors, setMirrors] = useState(list.from?.at.filter((p) => p.startsWith('https:')).join('\n') ?? '');
  const [pinIpfs, setPinIpfs] = useState(mac);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [needsHosting, setNeedsHosting] = useState(false);
  const [done, setDone] = useState<{ cid: string; ipfsCid?: string; waiting: boolean }>();

  const hasKey = !!library.me?.kept;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!bridge.continueList || !hasKey) return;
    const at = mirrors
      .split(/\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (at.some((p) => !isPlace(p))) {
      setError(explainFailure('place'));
      return;
    }
    setBusy(true);
    setError('');
    setNeedsHosting(false);
    const res = await runSigned('continue:' + list.key, () =>
      bridge.continueList!({
        key: list.key,
        community: community.trim(),
        name: name.trim(),
        about: about.trim(),
        at,
        pinIpfs: mac && pinIpfs,
      }),
    );
    setBusy(false);
    if ('cid' in res) setDone({ cid: res.cid, ipfsCid: res.ipfsCid, waiting: res.waiting });
    else if ('refused' in res) setError(`The community refused it${res.refused ? `: “${res.refused}”` : '.'}`);
    else if ('reason' in res) {
      setError(explainFailure(res.reason));
      if (res.needsHosting || res.reason === 'hosting' || res.reason === 'mirror-mismatch') setNeedsHosting(true);
    }
  };

  const saveMirrorFirst = async () => {
    if (!bridge.mirrorList) return;
    await bridge.mirrorList(list.key, { name: name.trim(), about: about.trim() });
  };

  if (done) {
    return (
      <>
        <p className='verified-line'>
          <Icon name='verified' />
          {done.waiting ? 'Submitted for community approval' : 'Indexer continued under your key'}
        </p>
        <p>
          Your verified copy of <b>{name}</b> ({plural(list.count, 'book')}) has been posted to <code>{short(community.trim())}</code>. Existing readers reuse the parts
          they already cached.
        </p>
        <dl>
          <dt>Bitsocial post</dt>
          <dd>{done.cid}</dd>
          {done.ipfsCid && (
            <>
              <dt>Pinned on IPFS</dt>
              <dd>{'ipfs:' + done.ipfsCid}</dd>
            </>
          )}
        </dl>
        <Act className='primary' on='close'>
          Done
        </Act>
      </>
    );
  }

  return (
    <>
      <p>
        Continue <b>{list.name}</b> ({plural(list.count, 'book')}) under your own signing key using the verified parts already on this {mac ? 'Mac' : 'browser'}.
        {list.from && ` Originally published by ${short(list.from.author)}.`}
      </p>
      {!hasKey ? (
        <NeedKey mac={mac} />
      ) : (
        <form className='connections' onSubmit={(e) => void submit(e)}>
          <label>
            List name
            <input name='name' required maxLength={60} value={name} onChange={({ target }) => setName(target.value)} />
          </label>
          <label>
            Short description
            <input name='about' maxLength={300} value={about} onChange={({ target }) => setAbout(target.value)} placeholder='What this catalogue contains' />
          </label>
          <label>
            Community address
            <input
              name='community'
              required
              maxLength={120}
              spellCheck={false}
              placeholder='12D3KooW… or name.bso'
              value={community}
              onChange={({ target }) => setCommunity(target.value)}
            />
          </label>
          <label>
            Mirror URLs (optional, one per line — required for lists over ~170 books without IPFS)
            <textarea rows={2} spellCheck={false} placeholder='https://your-mirror.example/list/' value={mirrors} onChange={({ target }) => setMirrors(target.value)} />
          </label>
          {mac && (
            <label className='checkline'>
              <input type='checkbox' checked={pinIpfs} onChange={({ target }) => setPinIpfs(target.checked)} />
              <span>Pin large lists to this Mac’s IPFS node (Kubo) automatically</span>
            </label>
          )}
          {error && (
            <p className='error' role='alert'>
              {error}
            </p>
          )}
          {needsHosting && (
            <button type='button' className='secondary' onClick={() => void saveMirrorFirst()}>
              <Icon name='download' />
              Save mirror folder to host first
            </button>
          )}
          <div className='tools'>
            <button className='primary' disabled={busy || !community.trim() || !name.trim()}>
              {busy ? 'Publishing…' : 'Continue indexer'}
            </button>
          </div>
        </form>
      )}
    </>
  );
}

const todayDate = () => new Date().toISOString().slice(0, 10);

// In-app publisher for folders (Mac), .torrent files, open-access feeds (OPDS/Gutenberg/OpenAlex/arXiv/DOAB), or single OA entries.
export function PublishListDialog({ library }: { library: Library }) {
  const mac = useApp((s) => s.mac);
  const [name, setName] = useState('');
  const [about, setAbout] = useState('');
  const [community, setCommunity] = useState(library.rooms[0]?.key ?? '');
  const [mirrors, setMirrors] = useState('');
  const [pinIpfs, setPinIpfs] = useState(mac);
  const [books, setBooks] = useState<Book[]>([]);
  const [draftCreated] = useState(todayDate);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [needsHosting, setNeedsHosting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ cid: string; ipfsCid?: string; waiting: boolean }>();

  // Quick manual open-access book/paper adder.
  const [manualOpen, setManualOpen] = useState(false);
  const [mTitle, setMTitle] = useState('');
  const [mAuthor, setMAuthor] = useState('');
  const [mYear, setMYear] = useState('');
  const [mFormat, setMFormat] = useState<Format>('pdf');
  const [mUrl, setMUrl] = useState('');
  const [mDoi, setMDoi] = useState('');

  const hasKey = !!library.me?.kept;

  const mergeBooks = (incoming: Book[], skipped: number, suggestedName?: string) => {
    const map = new Map(books.map((b) => [b.id, b]));
    for (const b of incoming) if (validBook(b)) map.set(b.id, b);
    setBooks([...map.values()]);
    if (!name && suggestedName) setName(suggestedName);
    setStatus(`Added ${plural(incoming.length, 'work')}${skipped ? ` (${skipped} skipped)` : ''}.`);
    setError('');
  };

  const pickMac = async (kind: 'folder' | 'torrent' | 'import') => {
    if (!bridge.desktop) return;
    setError('');
    const result = await bridge.desktop.pickPublishSource(kind);
    if (!result) return;
    if (!result.books.length) {
      setError('No readable books were found in the selection.');
      return;
    }
    mergeBooks(result.books, result.skipped, result.name);
  };

  const onBrowserFiles = async (event: ChangeEvent<HTMLInputElement>) => {
    const selected = [...(event.target.files ?? [])];
    event.target.value = '';
    if (!selected.length) return;
    setError('');
    const added: Book[] = [];
    let skipped = 0;
    let suggested: string | undefined;
    for (const file of selected) {
      try {
        if (file.name.toLowerCase().endsWith('.torrent')) {
          const parsed = await openTorrent(new Uint8Array(await file.arrayBuffer()));
          if (parsed.closed) {
            skipped++;
            continue;
          }
          added.push(...booksFromBrowserTorrent(parsed));
          suggested ??= parsed.name.slice(0, 60);
        } else {
          const res = parseOpenAccessText(await file.text());
          added.push(...res.books);
          skipped += res.skipped;
          suggested ??= file.name.replace(/\.[^.]+$/, '').slice(0, 60);
        }
      } catch {
        skipped++;
      }
    }
    if (!added.length) setError('No usable books were found in those files.');
    else mergeBooks(added, skipped, suggested);
  };

  const addManual = () => {
    const cleanUrl = mUrl.trim();
    const cleanTitle = normalizeTitle(mTitle);
    const cleanDoi = mDoi
      .trim()
      .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')
      .replace(/^doi:\s*/i, '');
    if (!cleanTitle || !isOpenUrl(cleanUrl)) {
      setError('Enter a title and a valid https:// open-access file URL.');
      return;
    }
    if (cleanDoi && !isDoi(cleanDoi)) {
      setError('DOI should look like 10.1000/xyz123.');
      return;
    }
    const slug =
      cleanTitle
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .slice(0, 40) || 'work';
    const id = `oa:${slug}-${Date.now().toString(36)}`;
    const yearNum = Number(mYear);
    const book: Book = {
      id,
      title: cleanTitle,
      author: mAuthor.trim().slice(0, 200),
      volume: '',
      year: yearNum >= 1450 && yearNum <= 2099 ? yearNum : 0,
      language: normalizeLanguage('eng'),
      btih: '',
      formats: [mFormat],
      files: [{ format: mFormat, path: `oa/${slug}${endings[mFormat]}`, bytes: 0, url: cleanUrl }],
      ...(cleanDoi && { doi: cleanDoi }),
    };
    if (!validBook(book)) {
      setError('Check the title, year, and open-access URL.');
      return;
    }
    mergeBooks([book], 0);
    setMTitle('');
    setMAuthor('');
    setMYear('');
    setMUrl('');
    setMDoi('');
    setManualOpen(false);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!bridge.publishList || !hasKey || !books.length) return;
    const at = mirrors
      .split(/\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (at.some((p) => !isPlace(p))) {
      setError(explainFailure('place'));
      return;
    }
    setBusy(true);
    setError('');
    setNeedsHosting(false);
    const res = await runSigned('publish:' + name.trim(), () =>
      bridge.publishList!({
        name: name.trim(),
        about: about.trim(),
        books,
        community: community.trim(),
        created: draftCreated,
        at,
        pinIpfs: mac && pinIpfs,
      }),
    );
    setBusy(false);
    if ('cid' in res) setDone({ cid: res.cid, ipfsCid: res.ipfsCid, waiting: res.waiting });
    else if ('refused' in res) setError(`The community refused it${res.refused ? `: “${res.refused}”` : '.'}`);
    else if ('reason' in res) {
      setError(explainFailure(res.reason));
      if (res.needsHosting || res.reason === 'hosting' || res.reason === 'mirror-mismatch') setNeedsHosting(true);
    }
  };

  const saveDraftMirror = async () => {
    if (!bridge.exportMirrorDraft || !books.length || !name.trim()) return;
    setError('');
    const res = await bridge.exportMirrorDraft({
      name: name.trim(),
      about: about.trim(),
      books,
      created: draftCreated,
    });
    if (res.ok) setStatus(`Saved mirror files (${plural(res.count ?? books.length, 'work')}). Upload them to HTTPS and paste the folder URL above.`);
    else if (res.reason !== 'cancelled') setError(explainFailure(res.reason ?? 'worker'));
  };

  if (done) {
    return (
      <>
        <p className='verified-line'>
          <Icon name='verified' />
          {done.waiting ? 'Submitted for community approval' : 'Indexer list published'}
        </p>
        <p>
          <b>{name}</b> ({plural(books.length, 'work')}) is now announced in <code>{short(community.trim())}</code>. Readers can add it from Indexers or Directories.
        </p>
        <dl>
          <dt>Bitsocial post</dt>
          <dd>{done.cid}</dd>
          {done.ipfsCid && (
            <>
              <dt>Pinned on IPFS</dt>
              <dd>{'ipfs:' + done.ipfsCid}</dd>
            </>
          )}
        </dl>
        <Act className='primary' on='close'>
          Done
        </Act>
      </>
    );
  }

  return (
    <>
      <p>
        Publish a signed catalogue from local books, .torrent files, or open-access feeds (OPDS, Project Gutenberg CSV, DOAB/OAPEN, OpenAlex, arXiv). You are responsible
        for the works you list.
      </p>
      {!hasKey ? (
        <NeedKey mac={mac} />
      ) : (
        <form className='connections' onSubmit={(e) => void submit(e)}>
          <div className='inline-tools'>
            {mac ? (
              <>
                <button type='button' className='secondary' onClick={() => void pickMac('folder')}>
                  <Icon name='folder' />
                  Book folder
                </button>
                <button type='button' className='secondary' onClick={() => void pickMac('torrent')}>
                  <Icon name='plus' />
                  .torrent files
                </button>
                <button type='button' className='secondary' onClick={() => void pickMac('import')}>
                  <Icon name='books' />
                  Import OA feed
                </button>
              </>
            ) : (
              <label className='secondary file-pick'>
                <Icon name='plus' />
                Pick .torrent or OA feed (OPDS / CSV / JSON / XML)
                <input type='file' multiple accept='.torrent,.json,.ndjson,.jsonl,.xml,.atom,.csv' hidden onChange={(e) => void onBrowserFiles(e)} />
              </label>
            )}
            <button type='button' className='quiet' onClick={() => setManualOpen((v) => !v)}>
              {manualOpen ? 'Hide manual entry' : '+ Add open-access URL'}
            </button>
          </div>

          {manualOpen && (
            <div className='subpanel'>
              <label>
                Title
                <input value={mTitle} onChange={({ target }) => setMTitle(target.value)} placeholder='Calculus Volume 1' />
              </label>
              <label>
                Author
                <input value={mAuthor} onChange={({ target }) => setMAuthor(target.value)} placeholder='Gilbert Strang' />
              </label>
              <div className='row-fields'>
                <label>
                  Year
                  <input value={mYear} onChange={({ target }) => setMYear(target.value)} placeholder='2024' maxLength={4} />
                </label>
                <label>
                  Format
                  <select value={mFormat} onChange={({ target }) => setMFormat(target.value as Format)}>
                    {allFormats.map((f) => (
                      <option key={f} value={f}>
                        {formatNames[f][0]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label>
                Open-access HTTPS URL
                <input value={mUrl} onChange={({ target }) => setMUrl(target.value)} placeholder='https://arxiv.org/pdf/2401.12345.pdf' spellCheck={false} />
              </label>
              <label>
                DOI (optional)
                <input value={mDoi} onChange={({ target }) => setMDoi(target.value)} placeholder='10.48550/arXiv.2401.12345' spellCheck={false} />
              </label>
              <button type='button' className='secondary' onClick={addManual}>
                Add to list
              </button>
            </div>
          )}

          {status && <p className='hint'>{status}</p>}
          {books.length > 0 && (
            <div className='preview-list'>
              <p className='hint'>
                <b>{plural(books.length, 'work')}</b> ready to publish.
              </p>
              <ul>
                {books.slice(0, 6).map((b) => (
                  <li key={b.id}>
                    <span>
                      <b>{b.title}</b>
                      {b.author && ` · ${b.author}`}
                      {b.year ? ` (${b.year})` : ''}
                    </span>
                    <button type='button' className='quiet' onClick={() => setBooks((cur) => cur.filter((x) => x.id !== b.id))}>
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
              {books.length > 6 && <p className='hint'>{`…and ${books.length - 6} more.`}</p>}
            </div>
          )}

          <label>
            List name
            <input required maxLength={60} value={name} onChange={({ target }) => setName(target.value)} placeholder='Open Textbooks 2026' />
          </label>
          <label>
            Short description
            <input maxLength={300} value={about} onChange={({ target }) => setAbout(target.value)} placeholder='Peer-reviewed open-access textbooks and papers' />
          </label>
          <label>
            Community address
            <input
              required
              maxLength={120}
              spellCheck={false}
              value={community}
              onChange={({ target }) => setCommunity(target.value)}
              placeholder='12D3KooW… or name.bso'
            />
          </label>
          <label>
            Mirror URLs (optional, one per line)
            <textarea rows={2} spellCheck={false} placeholder='https://your-host.example/list/' value={mirrors} onChange={({ target }) => setMirrors(target.value)} />
          </label>
          {mac && (
            <label className='checkline'>
              <input type='checkbox' checked={pinIpfs} onChange={({ target }) => setPinIpfs(target.checked)} />
              <span>Pin large lists to this Mac’s IPFS node (Kubo) automatically</span>
            </label>
          )}
          {error && (
            <p className='error' role='alert'>
              {error}
            </p>
          )}
          {needsHosting && bridge.exportMirrorDraft && (
            <button type='button' className='secondary' onClick={() => void saveDraftMirror()}>
              <Icon name='download' />
              {mac ? 'Save mirror folder to host first' : 'Download mirror .zip to host first'}
            </button>
          )}
          <div className='tools'>
            <button className='primary' disabled={busy || !books.length || !name.trim() || !community.trim()}>
              {busy ? 'Publishing…' : `Publish ${books.length ? plural(books.length, 'work') : 'list'}`}
            </button>
          </div>
        </form>
      )}
    </>
  );
}

const REPORT_REASONS = ['Wrong publication year or edition', 'Broken or unreadable file', 'Rights or copyright concern', 'Duplicate or spam listing', 'Other'];

export function ReportListingDialog({ book, library }: { book: PublicRow; library: Library }) {
  const mac = useApp((s) => s.mac);
  const communityLists = library.lists.filter((l) => l.from && (book.lists ?? [book.list]).includes(l.key));
  const [listKey, setListKey] = useState(communityLists[0]?.key ?? '');
  const [reason, setReason] = useState(REPORT_REASONS[0]);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  const hasKey = !!library.me?.kept;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!bridge.reportListing || !listKey) return;
    setBusy(true);
    setError('');
    const res = await runSigned('report:' + book.item, () => bridge.reportListing!({ listKey, bookId: book.item, title: book.title, reason, details: details.trim() }));
    setBusy(false);
    if ('cid' in res) setSent(true);
    else if ('refused' in res) setError(`The community refused the report${res.refused ? `: “${res.refused}”` : '.'}`);
    else if ('reason' in res) setError(explainFailure(res.reason));
  };

  if (!communityLists.length) {
    return (
      <>
        <p>
          <b>{book.title}</b> comes from the built-in Internet Archive public-domain catalogue. If its date or copyright mark is wrong, open an issue in the People’s
          Archive repository or flag the item on archive.org so the next catalogue build excludes it.
        </p>
        <Act className='primary' on='close'>
          Close
        </Act>
      </>
    );
  }
  if (sent) {
    return (
      <>
        <p className='verified-line'>
          <Icon name='verified' />
          Listing report posted
        </p>
        <p>Your report was posted to the community that hosts this indexer so the publisher and moderators can withdraw or correct the record.</p>
        <Act className='primary' on='close'>
          Done
        </Act>
      </>
    );
  }
  return (
    <>
      <p>
        Report <b>{book.title}</b> to the indexer that published it and the moderators of its Bitsocial community.
      </p>
      {!hasKey ? (
        <NeedKey mac={mac} />
      ) : (
        <form className='connections' onSubmit={(e) => void submit(e)}>
          {communityLists.length > 1 && (
            <label>
              Indexer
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
            Reason
            <select value={reason} onChange={({ target }) => setReason(target.value)}>
              {REPORT_REASONS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </label>
          <label>
            Evidence or notes
            <textarea
              rows={3}
              value={details}
              onChange={({ target }) => setDetails(target.value)}
              placeholder='For example: title page date, missing pages, or rights basis'
            />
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

// In-app picker for sharded `collection.json` bundles (e.g. Gutenberg / OpenAlex / DOAB shards)
// or single direct HTTPS catalogue mirror folders (`manifest.json`).
export function CollectionDialog() {
  const [url, setUrl] = useState('');
  const [looking, setLooking] = useState(false);
  const [found, setFound] = useState<InspectedCollection>();
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  const inspect = async (event: FormEvent) => {
    event.preventDefault();
    if (!bridge.inspectCollection || !url.trim()) return;
    setLooking(true);
    setError('');
    setStatus('');
    const result = await bridge.inspectCollection(url.trim()).catch((): InspectedCollection => ({ kind: 'error', reason: 'Could not reach that URL.' }));
    setLooking(false);
    setFound(result);
    if (result.kind === 'collection') {
      const added = new Set(result.added);
      setPicked(
        new Set(
          result.collection.shards
            .filter((s) => !added.has(s.folder))
            .slice(0, 4)
            .map((s) => s.folder),
        ),
      );
    } else if (result.kind === 'error') {
      setError(result.reason);
    }
  };

  const toggle = (folder: string) => {
    setPicked((cur) => {
      const next = new Set(cur);
      if (next.has(folder)) next.delete(folder);
      else next.add(folder);
      return next;
    });
  };

  const addSelected = async () => {
    if (!bridge.addDirectShard || !found || found.kind === 'error') return;
    setBusy(true);
    setError('');
    setStatus('');
    let okCount = 0;
    const failures: string[] = [];
    if (found.kind === 'manifest') {
      const res = await bridge.addDirectShard(found.baseUrl, found.sha256);
      if (res.ok) okCount++;
      else failures.push(res.reason);
    } else {
      for (const shard of found.collection.shards) {
        if (!picked.has(shard.folder)) continue;
        const res = await bridge.addDirectShard(found.baseUrl + shard.folder, shard.sha256);
        if (res.ok) okCount++;
        else failures.push(`${shard.name}: ${res.reason}`);
      }
    }
    setBusy(false);
    if (okCount > 0) {
      setStatus(`Added ${plural(okCount, 'catalogue shard')}. Searching begins immediately.`);
      if (!failures.length) setTimeout(() => commit({ dialog: null }), 500);
    }
    if (failures.length) setError(failures[0]);
  };

  return (
    <>
      <p>
        Open any hosted sharded collection (<code>collection.json</code>) or mirrored catalogue folder (<code>manifest.json</code>) over HTTPS. Every manifest and part is
        verified by SHA-256 before indexing.
      </p>
      <form className='look' onSubmit={(e) => void inspect(e)}>
        <label>
          Collection or mirror URL
          <input
            required
            spellCheck={false}
            maxLength={300}
            value={url}
            onChange={({ target }) => setUrl(target.value)}
            placeholder='https://example.org/gutenberg/collection.json'
          />
        </label>
        <button className='primary' disabled={looking || !url.trim()}>
          {looking ? 'Inspecting…' : 'Inspect shards'}
        </button>
      </form>
      {error && (
        <p className='error' role='alert'>
          {error}
        </p>
      )}
      {status && (
        <p className='verified-line' role='status'>
          <Icon name='verified' />
          {status}
        </p>
      )}
      {found?.kind === 'manifest' && (
        <section className='subpanel'>
          <strong>{found.name}</strong>
          {found.about && <p className='hint'>{found.about}</p>}
          <p className='hint'>{`${plural(found.count, 'book')} · ${bytes(found.bytes)} · SHA-256 ${short(found.sha256)}`}</p>
          {found.added ? (
            <span className='hint'>Already added.</span>
          ) : (
            <button type='button' className='primary' disabled={busy} onClick={() => void addSelected()}>
              {busy ? 'Adding…' : 'Add this catalogue'}
            </button>
          )}
        </section>
      )}
      {found?.kind === 'collection' && (
        <section className='subpanel'>
          <div>
            <strong>{found.collection.name}</strong>
            {found.collection.about && <p className='hint'>{found.collection.about}</p>}
            <p className='hint'>
              {`${plural(found.collection.total, 'work')} across ${plural(found.collection.shards.length, 'shard')} (split by ${found.collection.strategy})`}
            </p>
          </div>
          <div className='inline-tools'>
            <button
              type='button'
              className='quiet'
              onClick={() => setPicked(new Set(found.collection.shards.filter((s) => !found.added.includes(s.folder)).map((s) => s.folder)))}
            >
              Select all
            </button>
            <button type='button' className='quiet' onClick={() => setPicked(new Set())}>
              Clear
            </button>
          </div>
          <ul className='shard-list'>
            {found.collection.shards.map((shard) => {
              const already = found.added.includes(shard.folder);
              return (
                <li key={shard.folder}>
                  <label className='checkline'>
                    <input type='checkbox' disabled={already} checked={already || picked.has(shard.folder)} onChange={() => toggle(shard.folder)} />
                    <span>
                      <b>{shard.name}</b>
                      <small>{` · ${plural(shard.count, 'work')} · ${bytes(shard.bytes)}${already ? ' · already added' : ''}`}</small>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
          <button type='button' className='primary' disabled={busy || picked.size === 0} onClick={() => void addSelected()}>
            {busy ? 'Verifying & adding…' : `Add ${plural(picked.size, 'selected shard')}`}
          </button>
        </section>
      )}
    </>
  );
}
