// The frame around the results: navigation, search, notices and the status line.
import { useEffect, useLayoutEffect, useRef } from 'react';
import { BUILT_IN, formatNames as allFormats, formatsOf, kinds } from '../catalogue/format.ts';
import type { Format, Kind } from '../catalogue/format.ts';
import { go, toTop } from './actions.ts';
import { AboutPage } from './components/about.tsx';
import { Act, Outside } from './components/act.tsx';
import { bugReportingEnabled, openBugReport } from './components/bug-report-button.ts';
import { Details } from './components/details.tsx';
import { Modal } from './components/dialogs.tsx';
import { Facets } from './components/facets.tsx';
import { FaqPage } from './components/faq.tsx';
import { ForumPage } from './components/forum.tsx';
import { Badge, Dot, Icon, Wordmark } from './components/graphics.tsx';
import type { IconName } from './components/graphics.tsx';
import { Home } from './components/home.tsx';
import { Keep } from './components/keep.tsx';
import { ProfilePage } from './components/people.tsx';
import { Reader } from './components/reader.tsx';
import { Results, steps } from './components/results.tsx';
import { Settings } from './components/settings.tsx';
import { Sources } from './components/sources.tsx';
import { WebAnalytics } from './components/web-analytics.tsx';
import { brief, bytes, languageName, number, plural } from './lib/format.ts';
import { formatNames } from './lib/formats.ts';
import { count, kindNames } from './lib/kinds.ts';
import { issues, repository } from './lib/project.ts';
import { heldBy, holdsAll, indexerFor, isBusy, isList, isPublic, kindAs, labels, matchedBooks, periodNames, restOf } from './lib/library.ts';
import type { Choices, Library, Route, Sort } from './lib/library.ts';
import { commit, more, restyle, useApp } from './store.ts';
import type { Shown } from './store.ts';

const isApple = /Mac|iPhone|iPad/.test(navigator.platform);
const networks = {
  syncing: 'Checking sources',
  online: 'Bitsocial connected',
  cached: 'Saved sources',
  offline: 'Connect to Bitsocial',
};

function Navigation({ library }: { library: Library }) {
  const mac = useApp((s) => s.mac);
  const route = useApp((s) => s.route);
  const kind = useApp((s) => s.kind);
  const filter = useApp((s) => s.filter);
  const offline = library.indexes.filter((i) => !i.available && !['checking', 'loading', 'off'].includes(i.status)).length;
  const held = heldBy(library);
  const forumCount = library.topics.length || undefined;
  const entries: { to: Route; kind?: Kind; icon: IconName; label: string; count?: string | number; className?: string }[] = [
    { to: 'home', icon: 'home', label: 'Home' },
    // A phone has no room for every kind at the bottom, so it gets one page with a row of kinds.
    { to: 'browse', icon: 'all', label: 'Browse', className: 'phone' },
    ...kinds.map((k, i) => ({ to: 'browse' as const, kind: k, icon: kindNames[k].page, label: kindNames[k].tab, count: held[i] ? brief(held[i]) : undefined })),
    { to: 'saved', icon: mac ? 'mac' : 'saved', label: mac ? 'On this Mac' : 'Saved', count: library.saved.length, className: 'apart' },
    { to: 'sources', icon: 'layers', label: 'Sources', count: library.indexes.length },
    { to: 'forum', icon: 'talk', label: 'Forum', count: forumCount },
  ];
  const isHere = ({ to, kind: k, className }: (typeof entries)[number]) => route === to && !filter && (to !== 'browse' || className === 'phone' || kind === k);
  return entries.map((entry) => {
    const { to, kind: k, icon, label, count: n, className } = entry;
    return (
      <Act key={k ?? to} className={className} on={k ? 'tab' : 'route'} value={k ?? to} aria-current={isHere(entry) ? 'page' : 'false'}>
        <Icon name={icon} />
        <span>{label}</span>
        {n !== undefined && <small>{n}</small>}
        {to === 'sources' && library.news.length > 0 ? (
          <em className='new' role='img' aria-label={plural(library.news.length, 'new source')} title={plural(library.news.length, 'new source')} />
        ) : (
          to === 'sources' && offline > 0 && <em title={plural(offline, 'source') + ' unavailable'} />
        )}
      </Act>
    );
  });
}
// The way to the reader's profile, or to an account. Its ID can't be the address of the page, or the browser would move the focus here.
function Me({ library, id }: { library: Library | null; id: string }) {
  const isHere = useApp((s) => s.route === 'profile' && !s.person);
  const me = library?.me?.kept ? library.me : undefined;
  return (
    <Act id={id} on='person' value='' aria-current={isHere ? 'page' : 'false'} aria-label={me ? `Your profile, ${me.name}` : 'Your profile'} title='Your profile'>
      {me ? <Badge name={me.name} id={me.key} round /> : <Icon name='person' />}
      <span>{me?.name ?? 'Profile'}</span>
      {!me && library && <small>Sign up</small>}
    </Act>
  );
}
function Publishers({ library }: { library: Library }) {
  const filter = useApp((s) => s.filter);
  const active = library.indexes.filter((i) => i.status !== 'off');
  if (!active.length) return <p>None yet</p>;
  return active.map((i) => (
    <Act key={i.key} className='publisher' on='filter' value={i.key} aria-current={filter === i.key ? 'page' : 'false'} title={`${i.name} · ${labels[i.status]}`}>
      <Dot status={i.status} />
      <span>{i.name}</span>
      <small>{i.available ? brief(i.available) : '–'}</small>
    </Act>
  ));
}
function Activity({ library }: { library: Library }) {
  const { job } = library;
  if (!job || !isBusy(library)) return null;
  return (
    <Act on='active' title='Show this transfer'>
      <Icon name={job.action === 'seed' ? 'upload' : 'download'} />
      <span>{job.phase === 'stopping' ? 'Stopping…' : job.action === 'seed' ? 'Sharing' : 'Downloading'}</span>
    </Act>
  );
}

function Network({ library }: { library: Library }) {
  const starting = !!steps[library.trial];
  const syncing = library.status === 'syncing';
  const network = starting ? 'Starting private trial' : networks[library.status];
  // Nothing to say while the reader has neither a trial nor a node of their own. Settings lead there.
  if (!starting && library.status === 'offline') return null;
  return (
    <>
      <Act id='network' on='connect' title={network} disabled={starting}>
        <Icon name='signal' />
        <Dot status={library.status} />
        <span>{network}</span>
      </Act>
      <Act
        className={syncing ? 'icon loading' : 'icon'}
        id='refresh'
        on='refresh'
        aria-label='Check for new versions'
        title='Check for new versions  ⌘R'
        disabled={syncing || isBusy(library) || starting}
      >
        <span data-icon='refresh'>
          <Icon name='refresh' />
        </span>
      </Act>
    </>
  );
}
function Tools({ library }: { library: Library | null }) {
  const mac = useApp((s) => s.mac);
  const query = useApp((s) => s.query);
  const route = useApp((s) => s.route);
  // Somebody who opened one collection searches only that one.
  const within = useApp((s) => (s.route === 'browse' && s.shown?.filter && library ? indexerFor(library, s.shown.filter)?.name : ''));
  const kind = useApp((s) => (s.route === 'browse' ? s.kind : ''));
  const placeholder = within
    ? 'Search in ' + within
    : library && !library.catalogue
      ? 'Search title, author, year or book ID'
      : kind
        ? `Search ${kindNames[kind].tab.toLowerCase()}`
        : 'Search title, author or year';
  return (
    <div id='tools'>
      <label className='search' hidden={route === 'home'}>
        <span data-icon='search'>
          <Icon name='search' />
        </span>
        <input
          type='search'
          id='query'
          aria-label={within ? 'Search in ' + within : `Search ${kind ? kindNames[kind].tab.toLowerCase() : 'all files'}`}
          autoComplete='off'
          spellCheck={false}
          maxLength={160}
          placeholder={placeholder}
          value={query}
          onChange={({ target }) => {
            // It finds every kind of file from the pages that show none.
            if (route !== 'browse' && route !== 'saved') return go('browse', { query: target.value });
            toTop();
            return commit({ query: target.value, selection: '', source: '', opened: false });
          }}
        />
        <kbd>{mac ? '⌘ F' : isApple ? '⌘ K' : 'Ctrl K'}</kbd>
      </label>
      {mac && library && <Network library={library} />}
    </div>
  );
}

function Notice({ library }: { library: Library }) {
  const route = useApp((s) => s.route);
  const { problem, trial, status, indexes, damaged, rejected, limited } = library;
  const notices = [
    problem === 'trial' && 'The private trial stopped. Try it again, or see the guide for the tools it needs.',
    trial === 'idle' && status === 'cached' && route !== 'saved' && 'Showing saved sources. Start a new trial to look for others.',
    status === 'online' && indexes.some((i) => i.status === 'cached') && 'A source can’t be reached right now, so you see the copy that was saved.',
    problem === 'connection' && 'Couldn’t reach your Bitsocial node. Check its address.',
    problem === 'cache' && 'This source couldn’t be saved for offline use.',
    damaged > 0 && 'A saved file is damaged. Download it again to replace it.',
    rejected > 0 && 'Skipped ' + plural(rejected, 'source') + ' that failed the check.',
    limited && 'Showing part of a very long list of sources.',
  ].filter(Boolean);
  return (
    <div id='notice' role='status' hidden={!notices.length}>
      {notices.join(' ')}
    </div>
  );
}

// What narrows the list, for the layouts that have no room for the filters. The format has its own control there.
type Narrowing = Omit<Choices, 'format'>;
const choiceNames: { [K in keyof Narrowing]: (value: Narrowing[K]) => string } = {
  local: () => 'Saved',
  talk: () => 'With messages',
  language: languageName,
  period: (i) => periodNames[Number(i)],
  author: (name) => name,
};
const chosen = <K extends keyof Narrowing>(choices: Narrowing, name: K) => choices[name] && choiceNames[name](choices[name]);
function Chosen({ choices }: { choices: Choices }) {
  const names = (Object.keys(choiceNames) as (keyof Narrowing)[]).filter((name) => choices[name]);
  if (!names.length) return null;
  return (
    <p className='chosen'>
      {names.map((name) => (
        <Act key={name} on='unset' value={name} title='Remove this filter'>
          {chosen(choices, name)}
          <Icon name='close' />
        </Act>
      ))}
    </p>
  );
}

// The filters have this too. Here it is for the layouts, and the phones, that don’t show them.
const scanned: readonly Format[] = ['epub', 'pdf', 'text', 'djvu', 'daisy'];
function FormatChoice({ shown: { library, choices, route, kind } }: { shown: Shown }) {
  if (!library.lists.length && route !== 'saved') return null;
  const others = library.lists.some((l) => l.on && l.key !== BUILT_IN);
  const offered = (others || route === 'saved' ? allFormats : scanned).filter((f) => !kind || formatsOf[kind].includes(f));
  if (offered.length < 2) return null;
  return (
    <label className='sort'>
      <select
        id='format'
        aria-label='Format'
        value={choices.format}
        onChange={({ target }) => {
          toTop();
          commit({ choices: { ...choices, format: target.value as Format | '' } });
        }}
      >
        <option value=''>Any format</option>
        {offered.map((name) => (
          <option key={name} value={name}>
            {formatNames[name][name === 'text' ? 1 : 0]}
          </option>
        ))}
      </select>
      <span data-icon='down'>
        <Icon name='down' />
      </span>
    </label>
  );
}

function headingOf({ library, route, kind, filter, query }: Shown, mac: boolean) {
  if (route === 'saved') return mac ? 'On this Mac' : 'Saved';
  if (query.trim() && !filter) return `“${query.trim()}”`;
  return indexerFor(library, filter)?.name ?? (kind ? kindNames[kind].tab : library.catalogue ? 'All files' : 'All editions');
}
// How many there are of each kind, whichever of them is open.
function countsOf(shown: Shown): Map<Kind, number> {
  const { searched, found } = shown;
  const counts = new Map((searched ? (found.groups?.kind ?? []) : []) as [Kind, number][]);
  for (const book of matchedBooks(shown, 'kind')) if (!searched || !isPublic(book)) counts.set(kindAs(book), 1 + (counts.get(kindAs(book)) ?? 0));
  return counts;
}
// The kinds of file on a page that can show several. On larger screens the kinds have their own pages next to this.
function Kinds({ shown }: { shown: Shown }) {
  const { route, kind } = shown;
  const counts = countsOf(shown);
  const offered = route === 'saved' ? kinds.filter((k) => counts.has(k) || k === kind) : kinds;
  const row = useRef<HTMLElement>(null);
  // On a phone the row is wider than the screen, so the current kind may be out of sight.
  useLayoutEffect(() => {
    const now = row.current?.querySelector<HTMLElement>('[aria-current=true]');
    if (row.current && now) row.current.scrollLeft = now.offsetLeft + now.offsetWidth > row.current.clientWidth ? now.offsetLeft - 40 : 0;
  }, [kind, counts.size]);
  if (offered.length < 2) return null;
  return (
    <nav className='kinds' aria-label='Kinds of file' data-page={route === 'browse' && kind ? 'one' : undefined} ref={row}>
      <Act on='kind' value='' aria-current={!kind}>
        All
      </Act>
      {offered.map((k) => (
        <Act key={k} on='kind' value={k} aria-current={kind === k}>
          <Icon name={kindNames[k].page} />
          {kindNames[k].tab}
          {counts.has(k) && <small>{brief(counts.get(k) ?? 0)}</small>}
        </Act>
      ))}
    </nav>
  );
}
function Head({ shown }: { shown: Shown }) {
  const mac = useApp((s) => s.mac);
  const sort = useApp((s) => s.sort);
  const { library, searched, matches, query, route, kind } = shown;
  const sorts: [Sort, string][] = [
    ['grouped', searched ? (query.trim() ? 'Best match' : 'Most used') : 'By work'],
    ['talk', 'Last message'],
    ['title', 'Title'],
    ['author', kindNames[kind || 'book'].by],
    ['new', 'Newest'],
    ['old', 'Oldest'],
    ['size', 'Size'],
  ];
  // The lists have no file sizes to sort by.
  const isHidden = (value: Sort) => searched && !library.rows.length && (value === 'size' || (value === 'talk' && !library.talked.length));
  // A search on the page of one kind says what it left out.
  const all = kind && query.trim() && route === 'browse' ? [...countsOf(shown).values()].reduce((n, some) => n + some, 0) : 0;
  return (
    <section className='list-head'>
      <h1 id='heading'>{headingOf(shown, mac)}</h1>
      <span id='count' aria-live='polite'>
        {library.catalogue || route === 'saved' ? count(matches, kind || holdsAll(library)) : plural(matches, 'edition')}
      </span>
      {all > matches && (
        <Act className='link' on='all-kinds'>
          {`See all ${number(all)} files`}
        </Act>
      )}
      <Chosen choices={shown.choices} />
      <div className='order'>
        {!shown.filters && <FormatChoice shown={shown} />}
        <label className='sort'>
          <select
            id='sort'
            aria-label='Sort'
            value={sort}
            onChange={({ target }) => {
              toTop();
              commit({ sort: target.value as Sort });
            }}
          >
            {sorts.map(([value, label]) => (
              <option key={value} value={value} hidden={isHidden(value)}>
                {label}
              </option>
            ))}
          </select>
          <span data-icon='down'>
            <Icon name='down' />
          </span>
        </label>
      </div>
    </section>
  );
}

function Status({ shown: { library, route, kind } }: { shown: Shown }) {
  const mac = useApp((s) => s.mac);
  const { catalogue, status, indexes, saved } = library;
  const only = holdsAll(library);
  const rest = restOf(library, kind);
  if (route === 'saved')
    return (
      <span className='idle'>
        <Icon name={mac ? 'mac' : 'saved'} />
        {bytes(saved.reduce((n, b) => n + (b.bytes ?? 0), 0)) + (mac ? ' on this Mac' : ' in this browser')}
      </span>
    );
  // The start of a big collection arrives by itself. That only matters while looking through it.
  if (catalogue && rest && !pages.has(route))
    return (
      <>
        <Icon name='layers' />
        <span>{`${count(catalogue.ready, only)} loaded.`}</span>
        <Act className='link' on='load-rest'>
          {`Load all ${number(catalogue.count)} (${bytes(rest)})`}
        </Act>
      </>
    );
  if (catalogue && !catalogue.rest && !catalogue.complete && !catalogue.failed)
    return (
      <>
        <Icon name='refresh' />
        {` Loading: ${count(catalogue.ready, only)} of ${number(catalogue.count)}`}
      </>
    );
  if (status === 'syncing')
    return (
      <>
        <Icon name='refresh' /> Checking sources…
      </>
    );
  const signed = indexes.filter((i) => !isList(i));
  const available = signed.filter((i) => i.available).length;
  if (available)
    return (
      <>
        <Icon name='verified' />
        {`${available} of ${signed.length} sources ${status === 'cached' ? 'saved' : 'online'}`}
        <Act className='link' on='route' value='sources'>
          See them <Icon name='right' />
        </Act>
      </>
    );
  if (catalogue && (mac || !catalogue.failed))
    return (
      <span className='idle'>
        <Icon name='layers' />
        {`${count(catalogue.count, only)}. Your searches stay ${mac ? 'on this Mac' : 'in this browser'}.`}
      </span>
    );
  return (
    <span className='idle'>
      <Icon name='layers' />
      {`Your searches stay ${mac ? 'on this Mac' : 'in this browser'}.`}
    </span>
  );
}

// Results scroll in their own pane, or with the whole view on the shelves, where
// each shelf also scrolls sideways.
function useMoreRows() {
  useEffect(() => {
    const onScroll = ({ target }: Event) => {
      if (!(target instanceof HTMLElement)) return;
      const { scrollHeight, scrollTop, clientHeight, scrollWidth, scrollLeft, clientWidth } = target;
      const isShelf = target.parentElement?.className === 'shelf';
      if (!isShelf && !['results', 'view'].includes(target.id)) return;
      if ((isShelf ? scrollWidth - scrollLeft - clientWidth : scrollHeight - scrollTop - clientHeight) < 1200) void more();
    };
    document.addEventListener('scroll', onScroll, true);
    return () => document.removeEventListener('scroll', onScroll, true);
  }, []);
}
function viewOf({ library, route, book, opened, layout }: Shown) {
  if (steps[library.trial]) return 'blank';
  if (route === 'home') return 'home';
  if (route === 'sources' || route === 'forum' || route === 'profile' || route === 'about' || route === 'faq' || route === 'keep') return route;
  return book ? (opened ? 'record' : layout) : 'blank';
}

// These fill the whole view. The others show books.
const pages = new Set(['home', 'sources', 'forum', 'profile', 'about', 'faq', 'keep']);
function Page({ view, shown }: { view: string; shown: Shown }) {
  const forum = useApp((s) => s.forum);
  const person = useApp((s) => s.person);
  if (view === 'sources') return <Sources shown={shown} />;
  if (view === 'forum') return <ForumPage library={shown.library} view={forum} />;
  if (view === 'profile') return <ProfilePage library={shown.library} person={person} />;
  if (view === 'about') return <AboutPage />;
  if (view === 'faq') return <FaqPage />;
  return view === 'keep' ? <Keep shown={shown} /> : <Results shown={shown} />;
}

// Who made this and what it runs on. A phone shows it at the end of a page. Lists of files can go on
// without end, so there, and on larger screens, it is always at the bottom.
function Credits() {
  const mac = useApp((s) => s.mac);
  return (
    <div className='credits'>
      <Act className='link credits-extra' on='route' value='about'>
        About
      </Act>
      <Act className='link credits-extra' on='route' value='faq'>
        FAQ
      </Act>
      <Act className='link credits-extra' on='keep' value=''>
        Keep it alive
      </Act>
      {!mac && bugReportingEnabled ? (
        <button type='button' className='link' aria-haspopup='dialog' onClick={() => void openBugReport()}>
          Report a bug
        </button>
      ) : (
        <Outside className='link' to={issues}>
          Report a bug
        </Outside>
      )}
      <Outside className='link credits-extra' to={repository}>
        GitHub
      </Outside>
      <p>
        Powered by{' '}
        <Outside className='power' to='https://bitsocial.net'>
          <img src={import.meta.env.BASE_URL + 'bitsocial.svg'} alt='' width='16' height='16' />
          Bitsocial
        </Outside>{' '}
        and{' '}
        <Outside className='power' to='https://www.bittorrent.org'>
          BitTorrent
        </Outside>
      </p>
    </div>
  );
}

export function App() {
  const mac = useApp((s) => s.mac);
  const library = useApp((s) => s.library);
  const shown = useApp((s) => s.shown);
  const nav = useApp((s) => s.look.nav);
  const top = nav === 'top';
  const reading = useApp((s) => !!s.reading);
  // The web app shows its front page while the catalogue opens.
  const waiting = useApp((s) => !s.mac && s.route === 'home');
  const view = shown ? viewOf(shown) : waiting ? 'home' : 'blank';
  useMoreRows();
  const tools = <Tools library={library} />;
  const brand = (
    <Act id='brand' on='home' aria-label='People’s Archive, home'>
      <Wordmark />
    </Act>
  );
  const wide = nav === 'sidebar';
  const resize = wide ? 'Smaller menu' : 'Bigger menu, with numbers';
  return (
    <>
      <div id='shell' inert={reading}>
        <aside id='bar'>
          {top ? (
            brand
          ) : (
            <button type='button' id='resize' aria-label={resize} title={resize} onClick={() => restyle({ nav: wide ? 'rail' : 'sidebar' })}>
              <Icon name='menu' />
            </button>
          )}
          <nav id='nav' aria-label='Pages'>
            {library && <Navigation library={library} />}
          </nav>
          <div className='side-section'>
            <h2>Sources</h2>
            <div id='publishers'>{library && <Publishers library={library} />}</div>
          </div>
          <div id='activity' aria-live='polite'>
            {library && <Activity library={library} />}
          </div>
          <Me id='me' library={library} />
          <Act id='settings' on='settings' title={mac ? 'Settings  ⌘,' : undefined}>
            <span data-icon='tune'>
              <Icon name='tune' />
            </span>
            <span>Settings</span>
          </Act>
          {top && tools}
        </aside>
        <div id='stage'>
          <header id='toolbar'>
            {!top && brand}
            {!top && tools}
            {/* A phone has no room for these among the pages at the bottom. */}
            <Me id='me-top' library={library} />
            <Act className='icon' id='settings-top' on='settings' aria-label='Settings'>
              <Icon name='tune' />
            </Act>
          </header>
          {library && <Notice library={library} />}
          <div id='view' data-view={view} data-filters={shown?.filters ?? false}>
            <aside id='facets' aria-label='Filters'>
              {shown?.filters && <Facets shown={shown} />}
            </aside>
            <main>
              {shown && !pages.has(view) && <Head shown={shown} />}
              {shown && !pages.has(view) && <Kinds shown={shown} />}
              <div id='results'>
                {view === 'home' ? <Home shown={shown} /> : shown && <Page view={view} shown={shown} />}
                {pages.has(view) && <Credits />}
              </div>
            </main>
            <section id='detail' aria-label='Details'>
              {shown && !pages.has(view) && !steps[shown.library.trial] && <Details shown={shown} />}
            </section>
          </div>
          <footer id='footer' data-page={pages.has(view) || undefined}>
            <div className='status'>{shown && <Status shown={shown} />}</div>
            <Credits />
          </footer>
        </div>
      </div>
      <Modal />
      <Settings />
      <Reader />
      {!mac && <WebAnalytics />}
    </>
  );
}
