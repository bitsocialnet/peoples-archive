// About People’s Archive: why it exists, what the December 2026 lessons taught us,
// how the pieces fit together without a central server, and where the project is headed.
import { openForum } from '../actions.ts';
import { repository } from '../lib/project.ts';
import { Act, Outside } from './act.tsx';
import { Icon } from './graphics.tsx';

export function AboutPage() {
  return (
    <div className='page editorial-page'>
      <header>
        <h1>About People’s Archive</h1>
        <p className='lead'>
          A library that no single server, company, or moderator owns. Your searches stay on your device, files travel directly between readers, and independent
          communities run the catalogues and Forum.
        </p>
      </header>

      <section className='editorial-section'>
        <h2>Why central websites fail</h2>
        <p>
          For decades, online libraries have repeated the same fragile pattern: one website, one central database, one group of administrators holding the domains,
          accounts, and funds. When a domain is seized, a host pulls the plug, or an operator burns out, search, reading lists, comments, and user accounts disappear
          overnight—and impersonator sites selling fake memberships show up within hours.
        </p>
        <p>
          The December 2026 shutdown of Anna’s Archive proved both halves of the lesson. More than 99% of openly seeded files survived on BitTorrent across volunteers
          around the world, while the central website, accounts, donation funds, and unseeded private collections vanished in a single day. The files were resilient
          because copies were multiplied. The website was fragile because it lived in one place.
        </p>
        <blockquote className='pull-quote'>
          <p>
            “Let us save what remains: not by vaults and locks which fence them from the public eye and use, in consigning them to the waste of time, but by such a
            multiplication of copies, as shall place them beyond the reach of accident.”
          </p>
          <cite>Thomas Jefferson, letter to Ebenezer Hazard, February 18, 1791</cite>
        </blockquote>
      </section>

      <section className='editorial-section'>
        <h2>Four choices that make this different</h2>
        <div className='principles-grid'>
          <article>
            <h3>Search stays on your device</h3>
            <p>
              People’s Archive is not a search engine running on our servers. Catalogues load into your browser or Mac app and search runs locally. Nobody logs what you
              search for, and the app still opens and searches even when this website goes offline.
            </p>
          </article>
          <article>
            <h3>The right network for each job</h3>
            <p>
              Large files—books, research papers, music, film, comics, and software—travel over BitTorrent, where petabytes of public archives have already proven they
              can outlive any website. Small signed catalogues, discussions, and community votes travel peer-to-peer over Bitsocial.
            </p>
          </article>
          <article>
            <h3>Signed, replaceable Sources</h3>
            <p>
              Instead of one master database, you search whichever Sources you choose. Every Source is cryptographically signed by whoever compiled it. If a Source goes
              offline, anyone who already loaded it can keep using it, mirror it, or republish it under their own key.
            </p>
          </article>
          <article>
            <h3>A Forum without a global admin</h3>
            <p>
              Early archivists noted that the hardest barrier wasn’t technical or legal—it was isolation and losing places to coordinate. Our Forum organizes topics into
              open sections where independent communities compete openly, with zero global moderator able to silence everyone.
            </p>
          </article>
        </div>
      </section>

      <section className='editorial-section'>
        <h2>One website vs. People’s Archive</h2>
        <div className='compare-wrap'>
          <table className='compare-table'>
            <thead>
              <tr>
                <th scope='col'>Layer</th>
                <th scope='col'>One central website</th>
                <th scope='col'>People’s Archive</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Search</td>
                <td>Runs on one server; stops when the site goes down; logs queries</td>
                <td>Runs locally in your browser or Mac app; works offline; queries stay private</td>
              </tr>
              <tr>
                <td>Catalogues</td>
                <td>Single editorial database; one takedown wipes the whole index</td>
                <td>Multiple signed Sources you choose, reorder, mirror, or continue yourself</td>
              </tr>
              <tr>
                <td>Files</td>
                <td>Often gated behind central mirrors, quotas, or private embargoes</td>
                <td>Open BitTorrent swarms and direct open-access publishers; never embargoed</td>
              </tr>
              <tr>
                <td>Discussions &amp; lists</td>
                <td>Locked inside one site’s accounts; lost forever on shutdown</td>
                <td>Decentralized Bitsocial Forum with portable keys and competing communities</td>
              </tr>
              <tr>
                <td>Trust &amp; anti-scam</td>
                <td>Domain name only; easy for clone sites to sell fake memberships</td>
                <td>Cryptographic keys on every Source and community; never sells memberships</td>
              </tr>
              <tr>
                <td>Website survival</td>
                <td>Lose the domain or host and readers are stranded</td>
                <td>Static folder you can install offline or host on any mirror in minutes</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className='editorial-section'>
        <h2>The vision</h2>
        <p>
          We are in a narrow historical window where storage keeps getting cheaper while open access and cultural memory face mounting legal and commercial enclosure.
          Books are only the beginning: human culture also lives in scientific papers, recordings, documentary film, comics, historical photographs, and software.
        </p>
        <p>
          People’s Archive aims to give readers, researchers, librarians, and volunteer archivists one durable tool—free software that runs anywhere, connects signed
          catalogues across every medium, links edition corrections and preservation efforts directly to the works they describe, and makes helping seed rare files
          straightforward for anyone with spare disk space.
        </p>
      </section>

      <section className='editorial-section'>
        <h2>What works today—and what is still ahead</h2>
        <dl className='status-list'>
          <dt>Working now</dt>
          <dd>
            Offline-capable web app and Mac desktop app; instant local search across built-in public-domain Sources (Internet Archive, Project Gutenberg, and mixed media
            highlights); add any Source from a community, web link, OPDS/CSV/JSON list, or torrent file; mirror or continue offline Sources; built-in reader and media
            player; Forum with 10 open sections, live community browsing, general and file-linked discussions, and portable user keys.
          </dd>
          <dt>Being built next</dt>
          <dd>
            Community-run Sources for every section, transparent swarm health and “allocate spare space to rare files” preservation tools, shareable reading collections,
            and live community voting for Forum sections.
          </dd>
          <dt>Open source</dt>
          <dd>
            Licensed under GPL-3.0-or-later. Anyone can inspect the code, verify builds, host a mirror, or fork the client without asking permission.{' '}
            <Outside className='link' to={repository}>
              View the code on GitHub
            </Outside>
            .
          </dd>
        </dl>
      </section>

      <details className='technical'>
        <summary>Technical details</summary>
        <dl>
          <dt>Catalogue format</dt>
          <dd>
            Compact versioned manifests (catalogue/3 and catalogue/4) with SHA-256 verified gzipped parts and cover packs, indexed into local SQLite WASM or native
            SQLite.
          </dd>
          <dt>Source announcements</dt>
          <dd>Signed peoples-archive/index/2 posts published inside Bitsocial communities, carrying inline lists or HTTPS/IPFS mirror locators.</dd>
          <dt>Forum sections &amp; voting</dt>
          <dd>
            Built on BSIP-19 directory snapshots and BSIP-18 gossipsub voting gated by an optional ERC-5192 soulbound Curator Pass (CPASS). Subscriptions always pin exact
            community keys and never switch silently.
          </dd>
        </dl>
      </details>

      <section className='editorial-cta'>
        <h2>Try it yourself</h2>
        <div className='tools'>
          <Act className='primary' on='browse'>
            <Icon name='all' />
            Browse the archive
          </Act>
          <button type='button' className='secondary' onClick={() => openForum({ tab: 'sections' })}>
            <Icon name='talk' />
            Open the Forum
          </button>
          <Act className='secondary' on='route' value='sources'>
            <Icon name='layers' />
            Explore Sources
          </Act>
          <Act className='quiet' on='keep' value=''>
            Keep it alive
          </Act>
          <Act className='quiet' on='route' value='faq'>
            Read the FAQ
          </Act>
        </div>
      </section>
    </div>
  );
}
