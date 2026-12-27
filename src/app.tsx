// The frame around the results: navigation, search, notices and the status line.
import { useEffect } from 'react';
import { BUILT_IN, formatNames as allFormats } from '../catalogue/format.ts';
import type { Format } from '../catalogue/format.ts';
import { toTop } from './actions.ts';
import { Act } from './components/act.tsx';
import { Details } from './components/details.tsx';
import { Modal } from './components/dialogs.tsx';
import { DirectoriesPage } from './components/directories.tsx';
import { Facets } from './components/facets.tsx';
import { Dot, Icon, Mark } from './components/graphics.tsx';
import type { IconName } from './components/graphics.tsx';
import { Home } from './components/home.tsx';
import { Indexers } from './components/indexers.tsx';
import { Keep } from './components/keep.tsx';
import { PeoplePage } from './components/people.tsx';
import { Reader } from './components/reader.tsx';
import { Results, steps } from './components/results.tsx';
import { Settings } from './components/settings.tsx';
import { brief, bytes, languageName, number, plural } from './lib/format.ts';
import { formatNames } from './lib/formats.ts';
import { indexerFor, isBusy, isList, labels, periodNames } from './lib/library.ts';
import type { Choices, Library, Route, Sort } from './lib/library.ts';
import { commit, more, useApp } from './store.ts';
import type { Shown } from './store.ts';

const isApple = /Mac|iPhone|iPad/.test(navigator.platform);
const networks = {
  syncing: 'Checking indexers',
  online: 'Bitsocial connected',
  cached: 'Offline catalogues',
  offline: 'Connect to Bitsocial',
};

function Navigation({ library }: { library: Library }) {
  const mac = useApp((s) => s.mac);
  const route = useApp((s) => s.route);
  const filter = useApp((s) => s.filter);
  const offline = library.indexes.filter((i) => !i.available && !['checking', 'loading', 'off'].includes(i.status)).length;
  const winnerChanges = library.directories.slots.filter((s) => !!s.winnerNotice).length;
  const entries: { to: Route; icon: IconName; label: string; count?: string | number }[] = [
    { to: 'home', icon: 'home', label: 'Home' },
    { to: 'browse', icon: 'books', label: 'Browse', count: brief(library.rows.length + (library.catalogue?.ready ?? 0)) },
    { to: 'saved', icon: mac ? 'mac' : 'book', label: mac ? 'On this Mac' : 'Saved', count: library.saved.length },
    { to: 'indexes', icon: 'nodes', label: 'Indexers', count: library.indexes.length },
    { to: 'directories', icon: 'compass', label: 'Directories', count: library.directories.slots.length },
  ];
  return entries.map(({ to, icon, label, count }) => (
    <Act key={to} on='route' value={to} aria-current={route === to && !filter ? 'page' : 'false'}>
      <Icon name={icon} />
      <span>{label}</span>
      {count !== undefined && <small>{count}</small>}
      {to === 'indexes' && offline > 0 && <em title={plural(offline, 'indexer') + ' unavailable'} />}
      {to === 'directories' && winnerChanges > 0 && <em title={plural(winnerChanges, 'directory winner') + ' changed'} />}
    </Act>
  ));
}
function Publishers({ library }: { library: Library }) {
  const filter = useApp((s) => s.filter);
  const active = library.indexes.filter((i) => i.status !== 'off');
  if (!active.length) return <p>No active indexers</p>;
  return active.map((i) => (
    <Act
      key={i.key}
      className='publisher'
      on='filter'
      value={i.key}
      aria-current={filter === i.key ? 'page' : 'false'}
      title={`${i.name} · ${labels[i.status]} · ${i.key}`}
    >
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
  return (
    <>
      <Act id='network' on='connect' title={network + '. Connection settings'} disabled={starting}>
        <Icon name='signal' />
        <Dot status={library.status} />
        <span>{network}</span>
      </Act>
      <Act
        className={syncing ? 'icon loading' : 'icon'}
        id='refresh'
        on='refresh'
        aria-label='Refresh catalogues'
        title='Refresh catalogues  ⌘R'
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
  const indexers = route === 'indexes';
  const placeholder = indexers ? 'Search indexers' : library && !library.catalogue ? 'Search title, author, year or book ID' : 'Search title, author or year';
  return (
    <div id='tools'>
      <label className='search' hidden={route === 'home' || route === 'keep' || route === 'people' || route === 'directories'}>
        <span data-icon='search'>
          <Icon name='search' />
        </span>
        <input
          type='search'
          id='query'
          aria-label={indexers ? 'Search indexers' : 'Search books'}
          autoComplete='off'
          spellCheck={false}
          maxLength={160}
          placeholder={placeholder}
          value={query}
          onChange={({ target }) => {
            toTop();
            commit({ query: target.value, selection: '', source: '', opened: false });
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
    problem === 'trial' && 'The private trial stopped. Check local prerequisites or retry.',
    trial === 'idle' && status === 'cached' && route !== 'saved' && 'Showing saved catalogues. Start a new trial to discover current sources.',
    status === 'online' && indexes.some((i) => i.status === 'cached') && 'A catalogue is temporarily unavailable. Showing its last verified copy.',
    problem === 'connection' && 'Couldn’t reach the local Bitsocial node. Check connection settings.',
    problem === 'cache' && 'This catalogue could not be saved for offline use.',
    damaged > 0 && 'A saved copy failed verification. Download it again to replace it.',
    rejected > 0 && 'Skipped ' + plural(rejected, 'invalid announcement') + '.',
    limited && 'Showing a limited selection from this directory.',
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
function FormatChoice({ shown: { library, choices, route } }: { shown: Shown }) {
  if (!library.lists.length && route !== 'saved') return null;
  const others = library.lists.some((l) => l.on && l.key !== BUILT_IN);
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
        {(others ? allFormats : scanned).map((name) => (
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

function headingOf({ library, route, filter }: Shown, mac: boolean) {
  if (route === 'indexes') return 'Indexers';
  if (route === 'saved') return mac ? 'On this Mac' : 'Saved';
  return indexerFor(library, filter)?.name ?? (library.catalogue ? 'All books' : 'All editions');
}
function Head({ shown }: { shown: Shown }) {
  const mac = useApp((s) => s.mac);
  const sort = useApp((s) => s.sort);
  const { library, route, searched, matches } = shown;
  const sorts: [Sort, string][] = [
    ['grouped', searched ? 'Most used' : 'By work'],
    ['talk', 'Last message'],
    ['title', 'Title'],
    ['author', 'Author'],
    ['new', 'Newest'],
    ['old', 'Oldest'],
    ['size', 'Size'],
  ];
  // The lists have no file sizes to sort by.
  const isHidden = (value: Sort) => searched && !library.rows.length && (value === 'size' || (value === 'talk' && !library.talked.length));
  return (
    <section className='list-head'>
      <h1 id='heading'>{headingOf(shown, mac)}</h1>
      <span id='count' aria-live='polite'>
        {plural(matches, route === 'indexes' ? 'indexer' : library.catalogue ? 'book' : 'edition')}
      </span>
      <Chosen choices={shown.choices} />
      <div className='order' hidden={route === 'indexes'}>
        {!shown.filters && <FormatChoice shown={shown} />}
        <label className='sort'>
          <select
            id='sort'
            aria-label='Sort editions'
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

function Status({ shown: { library, route } }: { shown: Shown }) {
  const mac = useApp((s) => s.mac);
  const { catalogue, status, indexes, saved } = library;
  if (route === 'saved')
    return (
      <>
        <Icon name={mac ? 'mac' : 'book'} />
        {bytes(saved.reduce((n, b) => n + (b.bytes ?? 0), 0)) + (mac ? ' on this Mac' : ' in this browser')}
      </>
    );
  if (catalogue?.rest)
    return (
      <>
        <Icon name='books' />
        {`The ${number(catalogue.ready)} most used books are loaded.`}
        <Act className='link' on='load-rest'>
          {`Load all ${number(catalogue.count)} (${bytes(catalogue.rest)})`}
        </Act>
      </>
    );
  if (catalogue && !catalogue.complete && !catalogue.failed)
    return (
      <>
        <Icon name='refresh' />
        {` Loading: ${plural(catalogue.ready, 'book')} of ${number(catalogue.count)}`}
      </>
    );
  if (status === 'syncing')
    return (
      <>
        <Icon name='refresh' /> Checking signed catalogues…
      </>
    );
  const signed = indexes.filter((i) => !isList(i));
  const available = signed.filter((i) => i.available).length;
  if (available)
    return (
      <>
        <Icon name='verified' />
        {`${available} of ${signed.length} catalogues ${status === 'cached' ? 'cached' : 'verified'}`}
        <Act className='link' on='route' value='indexes'>
          View indexers <Icon name='right' />
        </Act>
      </>
    );
  if (catalogue && (mac || !catalogue.failed))
    return (
      <>
        <Icon name='books' />
        {`${plural(catalogue.count, 'book')}. Your searches stay ${mac ? 'on this Mac' : 'in this browser'}.`}
      </>
    );
  return (
    <>
      <Icon name='nodes' />
      {mac ? 'Local search · Bitsocial discovery' : 'Your searches stay in this browser.'}
    </>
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
  if (route === 'indexes' || route === 'directories' || route === 'keep' || route === 'people') return route;
  return book ? (opened ? 'record' : layout) : 'blank';
}

// These fill the whole view. The others show books.
const pages = new Set(['home', 'indexes', 'directories', 'keep', 'people']);
function Page({ view, shown }: { view: string; shown: Shown }) {
  if (view === 'indexes') return <Indexers shown={shown} />;
  if (view === 'directories') return <DirectoriesPage library={shown.library} />;
  if (view === 'people') return <PeoplePage library={shown.library} />;
  return view === 'keep' ? <Keep shown={shown} /> : <Results shown={shown} />;
}

export function App() {
  const mac = useApp((s) => s.mac);
  const library = useApp((s) => s.library);
  const shown = useApp((s) => s.shown);
  const top = useApp((s) => s.look.nav === 'top');
  const reading = useApp((s) => !!s.reading);
  const onPeople = useApp((s) => s.route === 'people');
  // The web app shows its front page while the catalogue opens.
  const waiting = useApp((s) => !s.mac && s.route === 'home');
  const view = shown ? viewOf(shown) : waiting ? 'home' : 'blank';
  useMoreRows();
  const tools = <Tools library={library} />;
  return (
    <>
      <div id='shell' inert={reading}>
        <aside id='bar'>
          <Act id='brand' on='home' aria-label='People’s Archive, home'>
            <span data-mark=''>
              <Mark name='logo' />
            </span>
            <strong className='wordmark'>People’s Archive</strong>
          </Act>
          <nav id='nav' aria-label='Library'>
            {library && <Navigation library={library} />}
          </nav>
          <div className='side-section'>
            <h2>Indexers</h2>
            <div id='publishers'>{library && <Publishers library={library} />}</div>
          </div>
          <div id='activity' aria-live='polite'>
            {library && <Activity library={library} />}
          </div>
          <Act id='people' on='people' aria-current={onPeople ? 'page' : 'false'}>
            <Mark />
            <span>People</span>
          </Act>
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
            <strong className='wordmark'>People’s Archive</strong>
            {!top && tools}
          </header>
          {library && <Notice library={library} />}
          <div id='view' data-view={view} data-filters={shown?.filters ?? false}>
            <aside id='facets' aria-label='Filters'>
              {shown?.filters && <Facets shown={shown} />}
            </aside>
            <main>
              {shown && !pages.has(view) && <Head shown={shown} />}
              <div id='results'>{view === 'home' ? <Home shown={shown} /> : shown && <Page view={view} shown={shown} />}</div>
            </main>
            <section id='detail' aria-label='Details'>
              {shown && !pages.has(view) && !steps[shown.library.trial] && <Details shown={shown} />}
            </section>
          </div>
          <footer id='footer'>{shown && <Status shown={shown} />}</footer>
        </div>
      </div>
      <Modal />
      <Settings />
      <Reader />
    </>
  );
}
