// What a reader can do so that the library outlives its website: a page, a short
// version of it for the home page, and one line that can be closed for good.
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { bytes, number } from '../lib/format.ts';
import { howToInstall, install, useInstall } from '../lib/install.ts';
import type { Library } from '../lib/library.ts';
import { indexerGuide, macApp } from '../lib/project.ts';
import { bridge, useApp } from '../store.ts';
import type { Shown } from '../store.ts';
import { Act } from './act.tsx';
import { Icon } from './graphics.tsx';
import type { IconName } from './graphics.tsx';
import { Fact } from './indexers.tsx';

type Way = { id: string; icon: IconName; title: string; short: string };
const web: Way = { id: 'install', icon: 'phone', title: 'Install the web app', short: 'It opens even if this website is gone.' };
const others: Way[] = [
  { id: 'desktop', icon: 'mac', title: 'Get the Mac app', short: 'It needs no website, and reaches more readers.' },
  { id: 'mirror', icon: 'globe', title: 'Host a mirror', short: 'Put this site on your own domain.' },
  { id: 'indexer', icon: 'nodes', title: 'Publish a list', short: 'Run your own indexer, or add another.' },
];

const Outside = ({ to, className, children }: { to: string; className: string; children: ReactNode }) => (
  <a className={className} href={to} target='_blank' rel='noopener noreferrer'>
    {children}
  </a>
);
function Entry({ way: { id, icon }, title, buttons, children }: { way: Way; title: string; buttons?: ReactNode; children: ReactNode }) {
  return (
    <article className='way' id={'keep-' + id}>
      <span className='sign'>
        <Icon name={icon} />
      </span>
      <div>
        <h2>{title}</h2>
        {children}
      </div>
      <div className='buttons'>{buttons}</div>
    </article>
  );
}

// Whether the app would open here without its website, and how much of the list it could search.
function Kept({ library: { catalogue } }: { library: Library }) {
  const [kept, setKept] = useState<boolean>();
  useEffect(() => {
    void bridge.browser?.isKept().then(setKept);
  }, []);
  if (!kept)
    return (
      <p className='state' role='status'>
        {kept === undefined ? 'Saving the app in this browser…' : 'This window can’t keep the app. Private windows usually can’t.'}
      </p>
    );
  const ready = catalogue?.ready ?? 0;
  return (
    <p className='state' role='status'>
      <Icon name='check' />
      <span>
        {ready ? `This browser has a copy, with ${number(ready)} books to search. ` : 'This browser has a copy.'}
        {!!catalogue?.rest && (
          <Act className='link' on='load-rest'>
            {`Add the other ${number(catalogue.count - ready)} (${bytes(catalogue.rest)})`}
          </Act>
        )}
      </span>
    </p>
  );
}
function Install({ library }: { library: Library }) {
  const { offer, installed } = useInstall();
  const [asked, setAsked] = useState(false);
  return (
    <Entry
      way={web}
      title={installed ? 'You have the web app' : web.title}
      buttons={
        !installed && (
          <button type='button' className='primary' onClick={() => (offer ? void install() : setAsked(true))}>
            {offer ? 'Install' : 'How to install'}
          </button>
        )
      }
    >
      <p>
        It opens like any other app, without a connection and even after this website is taken down. You can search, read what you saved, and still get books from other
        readers and archive.org.
      </p>
      {asked && !offer && (
        <p className='steps' role='status'>
          {howToInstall}
        </p>
      )}
      <Kept library={library} />
    </Entry>
  );
}

function Mirror() {
  const mac = useApp((s) => s.mac);
  const [state, setState] = useState<'' | 'busy' | 'done' | 'failed'>('');
  const [part, setPart] = useState(0);
  const save = async () => {
    setPart(0);
    setState('busy');
    const saved = await (bridge.desktop?.saveSite() ?? bridge.browser?.saveSite((done, total) => setPart(total ? done / total : 0)));
    // On the Mac, the reader may have closed the dialog.
    setState(saved ? 'done' : mac ? '' : 'failed');
  };
  return (
    <Entry
      way={others[1]}
      title='Host a mirror on your own domain'
      buttons={
        <>
          <button type='button' className='primary' onClick={() => void save()} disabled={state === 'busy'}>
            {mac ? 'Save the site' : state === 'busy' ? `Preparing, ${Math.floor(part * 100)}%` : 'Download the site'}
          </button>
          {mac ? (
            <Act className='link' on='guide' value='mirror'>
              Read the guide
            </Act>
          ) : (
            <Outside className='link' to='how-to-host.txt'>
              Read the guide
            </Outside>
          )}
        </>
      }
    >
      <p>
        The site is a folder of plain files, about 110 MB with the list of books. Any web host will do. Upload the folder, then tell people the address. Your copy keeps
        working if this one stops.
      </p>
      {state === 'done' && (
        <p className='state' role='status'>
          <Icon name='check' />
          {mac ? 'Saved. The guide is inside, as how-to-host.txt.' : 'Downloaded. Unzip it and follow how-to-host.txt inside.'}
        </p>
      )}
      {state === 'failed' && (
        <p className='steps' role='alert'>
          The site couldn’t be downloaded in full. Check your connection and try again.
        </p>
      )}
    </Entry>
  );
}

function Fragile() {
  return (
    <section className='fragile'>
      <h2>What can still go down</h2>
      <dl>
        <Fact label='This website'>If it goes, copies of the app still open, and so do mirrors. New readers need the address of one.</Fact>
        <Fact label='Its address'>
          Whoever takes over a domain can replace the web app the next time you open it online. The Mac app can’t be replaced that way, and neither can mirrors at other
          addresses.
        </Fact>
        <Fact label='archive.org'>Most books come from there today. Without it, you can only get the ones that other readers share.</Fact>
        <Fact label='Trackers'>
          Browsers find each other through two public trackers. If both stop, browsers can’t share books. The Mac app can also find readers without them.
        </Fact>
        <Fact label='Routers'>
          The app finds communities and their lists through a few public servers.{' '}
          <Act className='link' on='connections'>
            See or change them
          </Act>
        </Fact>
        <Fact label='Your browser'>
          It may clear what it keeps when space runs low. Safari does so after seven days of use without a visit, unless the app is installed. Save books you care about
          as files.
        </Fact>
        <Fact label='GitHub'>The Mac app and the source code are published there. Copies that people have keep working.</Fact>
      </dl>
    </section>
  );
}

export function Keep({ shown: { library } }: { shown: Shown }) {
  const mac = useApp((s) => s.mac);
  return (
    <div className='indexers keep'>
      <header>
        <h1>Keep it alive</h1>
        <p>Websites get taken down. A library is much harder to lose when many people have a copy. Here is what you can do.</p>
      </header>
      {!mac && <Install library={library} />}
      {mac ? (
        <Entry way={others[0]} title='You have the Mac app'>
          <p>It needs no website. The list of books and everything you save are on this Mac.</p>
        </Entry>
      ) : (
        <Entry
          way={others[0]}
          title={others[0].title}
          buttons={
            <Outside className='primary' to={macApp}>
              Get the Mac app
            </Outside>
          }
        >
          <p>
            It needs no website at all. It reaches many more readers than a browser can, and keeps books as ordinary files on your Mac. For Macs with Apple silicon and
            macOS 15 or later.
          </p>
        </Entry>
      )}
      <Mirror />
      <Entry
        way={others[2]}
        title='Publish a list of books'
        buttons={
          <>
            {bridge.publishList ? (
              <Act className='primary' on='publish-indexer'>
                Publish a list
              </Act>
            ) : (
              <Act className='primary' on='add-indexer'>
                Add an indexer
              </Act>
            )}
            <Act className='secondary' on='directories'>
              Browse directories
            </Act>
            {mac ? (
              <Act className='link' on='guide' value='indexer'>
                CLI guide
              </Act>
            ) : (
              <Outside className='link' to={indexerGuide}>
                CLI guide
              </Outside>
            )}
          </>
        }
      >
        <p>An indexer is anyone who publishes a list of books. The more there are, the less any one of them matters. Run your own, or add one that you trust.</p>
      </Entry>
      <Fragile />
    </div>
  );
}

// For the home page.
export function Ways() {
  const mac = useApp((s) => s.mac);
  return (
    <section>
      <h2>Keep it alive</h2>
      <div className='helps'>
        {[...(mac ? [] : [web]), ...others.slice(mac ? 1 : 0)].map(({ id, icon, title, short }) => (
          <Act key={id} className='help' on='keep' value={id}>
            <Icon name={icon} />
            <span>
              <strong>{title}</strong>
              <span>{short}</span>
            </span>
          </Act>
        ))}
      </div>
    </section>
  );
}
export function Banner() {
  const mac = useApp((s) => s.mac);
  const installed = useInstall((s) => s.installed);
  const [closed, setClosed] = useState(() => localStorage.getItem('banner') === 'closed');
  if (mac || installed || closed) return null;
  return (
    <aside className='banner' aria-label='Keep it alive'>
      <p>
        Websites get taken down. This one can keep working for you.
        <Act className='link' on='keep' value=''>
          See how
        </Act>
      </p>
      <button
        type='button'
        className='icon'
        aria-label='Close for good'
        title='Close for good'
        onClick={() => {
          localStorage.setItem('banner', 'closed');
          setClosed(true);
        }}
      >
        <Icon name='close' />
      </button>
    </aside>
  );
}
