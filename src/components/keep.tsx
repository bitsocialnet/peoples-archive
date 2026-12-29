// What a reader can do so that the library outlives its website: a page, a short
// version of it for the home page, and one line that can be closed for good.
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { trackArchiveAction } from '../lib/analytics/index.ts';
import { bytes, number } from '../lib/format.ts';
import { howToInstall, install, useInstall } from '../lib/install.ts';
import type { Library } from '../lib/library.ts';
import { collectionGuide, macApp } from '../lib/project.ts';
import { bridge, useApp } from '../store.ts';
import type { Shown } from '../store.ts';
import { Act, Outside } from './act.tsx';
import { Icon } from './graphics.tsx';
import type { IconName } from './graphics.tsx';
import { Fact } from './sources.tsx';

type Way = { id: string; icon: IconName; title: string; short: string };
const web: Way = { id: 'install', icon: 'phone', title: 'Install the app', short: 'It opens even if this website is gone.' };
const others: Way[] = [
  { id: 'collection', icon: 'layers', title: 'Add a source', short: 'More files, from anywhere.' },
  { id: 'mirror', icon: 'globe', title: 'Put up a copy', short: 'This whole site, at your own address.' },
  { id: 'desktop', icon: 'mac', title: 'Use it on a Mac', short: 'No website needed, and more people in reach.' },
];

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
        {ready ? `This browser has a copy, with ${number(ready)} files to search. ` : 'This browser has a copy.'}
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
      title={installed ? 'You have the app' : web.title}
      buttons={
        !installed && (
          <button
            type='button'
            className='primary'
            onClick={() => {
              trackArchiveAction('keep_action', { action: 'install' });
              if (offer) void install();
              else setAsked(true);
            }}
          >
            {offer ? 'Install' : 'How to install'}
          </button>
        )
      }
    >
      <p>
        It opens like any other app, without a connection and even after this website is taken down. You can search, read what you saved, and still get files from other
        people and archive.org.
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
    trackArchiveAction('keep_action', { action: 'mirror_site' });
    const saved = await (bridge.desktop?.saveSite() ?? bridge.browser?.saveSite((done, total) => setPart(total ? done / total : 0)));
    // On the Mac, the reader may have closed the dialog.
    setState(saved ? 'done' : mac ? '' : 'failed');
  };
  return (
    <Entry
      way={others[1]}
      title='Put up a copy of this site'
      buttons={
        <>
          <button type='button' className='primary' onClick={() => void save()} disabled={state === 'busy'}>
            {mac ? 'Save the site' : state === 'busy' ? `Preparing, ${Math.floor(part * 100)}%` : 'Download the site'}
          </button>
          {mac ? (
            <Act className='link' on='guide'>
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
        The site is a folder of plain files, about 110 MB. Any web host will do. Upload the folder and tell people the address. Your copy keeps working if this one stops.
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
        <Fact label='This website'>If it goes, installed apps still open, and so do copies of the site. New people need the address of one.</Fact>
        <Fact label='Its address'>
          Whoever takes over a domain can replace the web app the next time you open it online. The Mac app can’t be replaced that way, and neither can copies at other
          addresses.
        </Fact>
        <Fact label='archive.org'>Most files come from there today. Without it, you can only get the ones that other people share.</Fact>
        <Fact label='Finding other people'>
          Browsers find each other through two public servers, called trackers. If both stop, browsers can’t share files. The Mac app can also find people without them.
        </Fact>
        <Fact label='Finding communities'>
          The app finds communities and what they share through a few public servers.{' '}
          <Act className='link' on='connections'>
            See or change them
          </Act>
        </Fact>
        <Fact label='Your browser'>
          It may clear what it keeps when space runs low. Safari does so after seven days of use without a visit, unless the app is installed. Save books you care about
          as files.
        </Fact>
        <Fact label='GitHub'>The source code is published there. Copies that people have keep working.</Fact>
      </dl>
    </section>
  );
}

export function Keep({ shown: { library } }: { shown: Shown }) {
  const mac = useApp((s) => s.mac);
  return (
    <div className='page keep'>
      <header>
        <h1>Keep it alive</h1>
        <p>Websites get taken down. An archive is much harder to lose when many people have a copy. Here is what you can do.</p>
      </header>
      {!mac && <Install library={library} />}
      {mac ? (
        <Entry way={others[2]} title='You have the Mac app'>
          <p>It needs no website. The sources and everything you save are on this Mac.</p>
        </Entry>
      ) : (
        <Entry
          way={others[2]}
          title={others[2].title}
          buttons={
            <Outside className='secondary' to={macApp}>
              How to build it
            </Outside>
          }
        >
          <p>
            The Mac app needs no website at all. It reaches many more people than a browser can, and keeps everything as ordinary files. There is no download yet, so for
            now you build it yourself, on a Mac with Apple silicon and macOS 15 or later.
          </p>
        </Entry>
      )}
      <Mirror />
      <Entry
        way={others[0]}
        title='Add a source, and share it'
        buttons={
          <>
            <Act className='primary' on='add-collection'>
              Add a source
            </Act>
            <Outside className='link' to={collectionGuide}>
              Make a large one
            </Outside>
          </>
        }
      >
        <p>The more sources there are, the less any one of them matters. Add files from anywhere, then share them from the Sources page.</p>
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
        {[...(mac ? [] : [web]), ...others.slice(0, mac ? 2 : 3)].map(({ id, icon, title, short }) => (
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
