// Frequently Asked Questions: plain, direct answers about Sources, files, the Forum,
// privacy, analytics, copyright, and how to help keep the archive alive.
import { CURATOR_PASS } from '../../directories/shipped.ts';
import { openForum } from '../actions.ts';
import { issues, repository } from '../lib/project.ts';
import { Act, Outside } from './act.tsx';

type QA = { id: string; q: string; open?: boolean; a: React.ReactNode };

export function FaqPage() {
  const basics: QA[] = [
    {
      id: 'what-is-it',
      open: true,
      q: 'What is People’s Archive?',
      a: (
        <p>
          People’s Archive is free, open-source software for finding, reading, saving, discussing, and sharing books, research papers, music, film, images, and software.
          Unlike a traditional website, there is no central search server or central account database: the app runs on your own device and connects directly to signed
          Sources and independent communities.
        </p>
      ),
    },
    {
      id: 'is-it-annas',
      open: true,
      q: 'Is this affiliated with Anna’s Archive? Do you sell memberships?',
      a: (
        <p>
          No. People’s Archive is an independent project with its own name, code, and decentralized design. We never sell “fast downloads,” VIP tiers, or lifetime
          memberships, and we never ask for accounts or logins to search or download. Be wary of any website asking for payment in our name or imitating shut-down
          archives.
        </p>
      ),
    },
    {
      id: 'what-if-site-goes-down',
      q: 'What happens if peoples-archive.org disappears?',
      a: (
        <p>
          If you installed the web app on your device, it still opens offline and keeps searching your loaded Sources. The Mac desktop app never relies on this website at
          all. And because the site itself is a plain static folder, anyone can host a copy at another web address—see{' '}
          <Act className='link' on='keep' value=''>
            Keep it alive
          </Act>
          .
        </p>
      ),
    },
    {
      id: 'mac-vs-web',
      q: 'What is the difference between the web app and the Mac app?',
      a: (
        <p>
          The web app opens instantly in any modern browser, works offline once cached, and connects to WebTorrent peers and open-access hosts. The Mac desktop app stores
          saved files as normal files in Finder, reaches the full BitTorrent network (not just browser peers), and can run your profile on your own computer.
        </p>
      ),
    },
  ];

  const sourcesQa: QA[] = [
    {
      id: 'what-is-a-source',
      q: 'What is a “Source”?',
      a: (
        <p>
          A Source is a catalogue of files compiled and cryptographically signed by someone—an archive, a community, or yourself. People’s Archive ships with
          public-domain starter Sources so you can search right away, and you can add, turn off, reorder, mirror, or remove any Source on the{' '}
          <Act className='link' on='route' value='sources'>
            Sources
          </Act>{' '}
          page.
        </p>
      ),
    },
    {
      id: 'where-do-files-come-from',
      q: 'Where do the actual files live?',
      a: (
        <p>
          People’s Archive does not host book or media files on a central server. Files come either peer-to-peer over BitTorrent (verified piece-by-piece against the
          exact file hash) or directly from open-access publishers such as Internet Archive, Project Gutenberg, arXiv, and DOAB.
        </p>
      ),
    },
    {
      id: 'how-to-add-source',
      q: 'How can I add or share my own files?',
      a: (
        <p>
          Click{' '}
          <Act className='link' on='add-collection'>
            Add a source
          </Act>{' '}
          to paste a community address, a web link, the RSS feed of a torrent site, a magnet link, or an OPDS/CSV/JSON list—or pick a folder of files on Mac. Local
          sources stay private on your device until you choose “Share with others” to announce them in a community.
        </p>
      ),
    },
    {
      id: 'source-offline',
      q: 'What if a Source’s original compiler goes offline?',
      a: (
        <p>
          Your device keeps verified copies of the catalogue data it has loaded. From the Sources menu, you can download a portable static copy or choose “Bring it back”
          to republish that verified catalogue under your own key so others can keep using it.
        </p>
      ),
    },
  ];

  const forumQa: QA[] = [
    {
      id: 'how-forum-works',
      q: 'How does the Forum work without a global administrator?',
      a: (
        <p>
          The{' '}
          <button type='button' className='link' onClick={() => openForum({ tab: 'sections' })}>
            Forum
          </button>{' '}
          is divided into open sections—six by kind of file and four for sources, preservation, requests, and governance. Independent Bitsocial communities run their own
          moderation and compete openly for each section. No single person controls every section, and you can always open or follow any community directly by its
          address.
        </p>
      ),
    },
    {
      id: 'forum-file-links',
      q: 'How do Forum discussions connect to files in the Archive?',
      a: (
        <p>
          When you start a topic and link a file from your archive—or write directly on a file’s page—the conversation appears in both places. Inside the Forum, linked
          threads display a native File Card so readers can jump straight into the work with one click.
        </p>
      ),
    },
    {
      id: 'account-and-key',
      q: 'Do I need an account to read or post?',
      a: (
        <p>
          You never need one to search, read, download, or browse the Forum. To write, sign up with an email and a password. That Bitsocial account works in every
          Bitsocial app and gives you a public profile. Or choose “Continue without email”, and the app only makes a key on your device and saves it in a small file.
        </p>
      ),
    },
    {
      id: 'who-runs-accounts',
      q: 'Who runs the accounts, and can they shut me out?',
      a: (
        <p>
          Bitsocial Forge, a company, runs the account service that is set at first. It keeps your email, your profile, and your key locked with your password. It can’t
          write as you or change what you wrote, but it could close your account. Save a copy of your key and that isn’t the end: with it you can write under the same
          name, and move your profile to your own Mac or server. You can also pick another account service when you sign up.{' '}
          <Act className='link' on='own-node'>
            How to run your own profile
          </Act>
        </p>
      ),
    },
    {
      id: 'community-voting',
      q: 'How do section rankings and voting work?',
      a: (
        <p>
          Each section can rank competing communities transparently via public peer-to-peer votes. When a section gains a new leading community, your subscriptions never
          move behind your back: the app notifies you and lets you choose whether to switch, keep both, or keep your current community. Voting takes a Curator Pass
          {CURATOR_PASS.contract ? '' : ', which isn’t on sale yet'}. The Forum has a page about it.
        </p>
      ),
    },
    {
      id: 'why-votes-cost-money',
      q: 'Why does voting cost money?',
      a: (
        <p>
          To keep votes from being spammed. Anyone can make a thousand wallets for free, so with free votes one person could outvote everybody else. The Curator Pass puts
          a price on each vote, and the money is a donation to the two developers of this app. Searching, reading, downloading and writing never need it. The app is open
          source, so anyone can make a version with another pass, or with none.
        </p>
      ),
    },
  ];

  const privacyQa: QA[] = [
    {
      id: 'privacy-search',
      q: 'What does People’s Archive see about what I search or read?',
      a: (
        <p>
          Nothing. Search happens locally on your device, and reading saved files happens offline. When you download a file via BitTorrent, load covers from archive.org,
          or connect to a Bitsocial community, those external peers or servers can see your IP address. You can hide external covers in Settings and use a VPN if you want
          to mask your IP address.
        </p>
      ),
    },
    {
      id: 'analytics-disclosure',
      q: 'Does peoples-archive.org use web analytics?',
      a: (
        <p>
          On the official <code>peoples-archive.org</code> web deployment only, we run privacy-sanitized, cookieless Vercel Web Analytics and Speed Insights to measure
          basic page performance and spot broken flows (like failed posts or bug reports). Before any event leaves your browser, we strip every search query, book ID,
          community address, thread ID, profile key, and custom source name—we only see coarse screen names (like <code>/browse</code> or <code>/forum/section</code>).
          The Mac app, offline copies, localhost, and third-party mirrors send zero analytics.
        </p>
      ),
    },
    {
      id: 'copyright',
      q: 'What about copyright and takedowns?',
      a: (
        <p>
          The built-in Sources shipped with People’s Archive contain works marked public domain in the United States or openly licensed by their publishers. If a built-in
          record is misdated or miscategorized, please{' '}
          <Outside className='link' to={issues}>
            report it on GitHub
          </Outside>{' '}
          so it can be corrected. You are responsible for any additional Sources or files you choose to add or share.
        </p>
      ),
    },
    {
      id: 'how-to-help',
      q: 'How can I help preserve knowledge and improve People’s Archive?',
      a: (
        <p>
          Install the app offline, put up a mirror of the static site, share verified Sources for topics you care about, help seed rare torrents on your computer, or
          contribute code and translations on{' '}
          <Outside className='link' to={repository}>
            GitHub
          </Outside>
          . You can also coordinate with other volunteers in{' '}
          <button type='button' className='link' onClick={() => openForum({ tab: 'sections', section: 'preservation' })}>
            /preservation/
          </button>
          .
        </p>
      ),
    },
  ];

  const groups: { id: string; title: string; items: QA[] }[] = [
    { id: 'basics', title: 'The basics', items: basics },
    { id: 'sources', title: 'Sources and files', items: sourcesQa },
    { id: 'forum', title: 'Forum, identity and voting', items: forumQa },
    { id: 'privacy', title: 'Privacy, legality and helping out', items: privacyQa },
  ];

  const jump = (id: string) => {
    document.getElementById('faq-' + id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className='page editorial-page faq-page'>
      <header>
        <h1>Frequently asked questions</h1>
        <p className='lead'>Direct answers about how People’s Archive works, what stays private, and how independent communities keep it running.</p>
        <nav className='faq-jump' aria-label='FAQ sections'>
          {groups.map((g) => (
            <button key={g.id} type='button' className='link' onClick={() => jump(g.id)}>
              {g.title}
            </button>
          ))}
        </nav>
      </header>

      {groups.map((group) => (
        <section key={group.id} id={'faq-' + group.id} className='faq-group'>
          <h2>{group.title}</h2>
          <div className='faq-list'>
            {group.items.map((item) => (
              <details key={item.id} className='faq-item' open={item.open || undefined}>
                <summary>{item.q}</summary>
                <div className='faq-answer'>{item.a}</div>
              </details>
            ))}
          </div>
        </section>
      ))}

      <section className='editorial-cta'>
        <h2>Still have a question?</h2>
        <p>Ask in the Forum’s Meta section, read the full overview, or open an issue on GitHub.</p>
        <div className='tools'>
          <button type='button' className='primary' onClick={() => openForum({ tab: 'sections', section: 'meta' })}>
            Ask in /meta/
          </button>
          <Act className='secondary' on='route' value='about'>
            Read About People’s Archive
          </Act>
          <Outside className='quiet' to={issues}>
            Open GitHub issues
          </Outside>
        </div>
      </section>
    </div>
  );
}
