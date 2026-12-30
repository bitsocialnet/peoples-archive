# Roadmap

What the first public version contains, what is built, and what each part waits on. Update this file in the change that finishes or reshapes an item.

Last reviewed December 29, 2026.

**Launch means `peoples-archive.org` and the Mac app together, with the full Sources + Bitsocial Forum social layer ready on day one.** Anyone can search, download, read, browse independent communities, and discuss works. Reading never needs an account. Writing takes a Bitsocial account, or a key that somebody keeps themselves. See [research/annas-blog-and-lessons.md](research/annas-blog-and-lessons.md) for the historical lessons behind these decisions.

**The library does not depend on Bitsocial Forge.** Forge is a company and has to comply with takedowns. It has no part in catalogues, search, files, sources or communities, and none of that runs on its servers or accounts.

**Accounts are the one exception, and only as a default.** Since December 29, 2026, sign-up offers the Bitsocial account that every Bitsocial app shares, which Forge runs. Forge could turn somebody away, so nothing may need it: anyone can keep a copy of their key, pick another account service, move their profile to their own node or Mac, or write without an account.

**Next: finding, voting on and discussing sources.** [The plan](docs/sources-launch-plan.md) says what is built, what is left and what waits on Tom.

## In the launch version

| Part | What it does | State | Waits on |
| --- | --- | --- | --- |
| Public-domain catalogue | Search the Internet Archive's scanned books published up to 1930 | **Built.** [1,394,226 books](catalogue/README.md), included in both apps | |
| Sources (`#sources`) | Signed catalogues you choose, reorder, turn off, mirror, or continue. One box (**Add a source**) takes links, files, torrents, folders, OPDS, OpenAlex, arXiv, DOAB, Gutenberg, or Bitsocial communities | **Built** in both apps (renamed from Collections so “Collections/Lists” can later mean curated reading shelves) | |
| Every kind of file | Pages for books, research, music, film, images and software. A source can hold any of them, and a saved recording, film or picture opens in the app | **Built** in both apps | |
| Suggested sources | [Project Gutenberg](catalogue/README.md#project-gutenberg) and a few [public-domain highlights](catalogue/README.md#public-domain-highlights) of every other kind, one click away | **Built.** 30,570 books and 36 other files | Larger public-domain sources of the other kinds |
| Plain words | No protocol names, keys or hashes on initial screens until somebody opens technical details. `test:collections` checks Home, Sources, Forum, About, and FAQ | **Built** in both apps | |
| Shared sources | Post one in any Bitsocial community, and add, order, turn off and remove those of others, including the built-in one. New ones in followed communities are pointed out, never added | **Built** in both apps, with [a tool and a guide](indexers/README.md) for large ones. Tested on a private network | The first public community, which needs Tom's approval |
| About & FAQ pages (`#about`, `#faq`) | Explain the mission, December 2026 shutdown lessons, architecture comparison, honest status, and privacy/analytics/copyright answers | **Built** in both apps | |
| Privacy-sanitized web analytics | Cookieless Vercel Web Analytics + Speed Insights + `vercel.json`, strictly gated to production `https://peoples-archive.org` web builds, stripping all queries, book IDs, community keys, CIDs, and profile addresses | **Built** (`src/lib/analytics/`, tested in `tests/analytics.test.ts`) | Ready for deployment once Forum & initial communities are approved |
| Whether a community fits | Say if it is made for something else, before anyone adds it or posts a list there | **Built** in both apps and the tool. It never blocks one | |
| Downloads and sharing | PDF, plain text, EPUB, DjVu, MOBI, comics and more, from readers or from archive.org | **Built** in both apps. Not yet tested with outside readers | |
| Covers | Linked from archive.org, with a designed one when there is none | **Built.** No picture is stored in this project | |
| Works offline, and can be copied | Install the web app, save the whole site, host a mirror | **Built.** [Mirror guide](MIRROR.md) | A domain, and publishing |
| Bitsocial accounts ([BSIP-26](https://github.com/bitsocialnet/BSIPs/blob/master/BSIPS/bsip-26.md)) | Email and password, once for every Bitsocial app. The key is made on the device and stored locked with the password. **Profile** is above Settings in the menu, and next to it at the top | **Built** in both apps, with [`@bitsocial/account-client`](https://www.npmjs.com/package/@bitsocial/account-client). Tested against a stand-in service with a real node | Forge RPC opening to the public, and `peoples-archive.org` on the list of its sign-up check |
| Profiles ([BSIP-14](https://github.com/bitsocialnet/BSIPs/blob/master/BSIPS/bsip-14.md)) | A page with a name, a picture, a few lines, the date somebody joined, and notes. It runs with their account, on their own node or on their Mac, and can move between them. Followers keep it online | **Built** in [both apps](profiles/README.md). Tested on a private network. Posts are not copied to the profile yet, which BSIP-14 allows | A first test on the public network, which needs Tom's approval |
| Background use | Start at login and keep running, only if the reader turns it on | **Built** | |
| Pages hosted at home, in browsers | Seeders with a public address pass them on | Software exists. [How it works](profiles/README.md#in-a-browser) | Several people who run a seeder, none of them on Forge servers |
| Writing about books | Messages and replies on a book's page, in any community that the reader adds | **Built** in both apps. Tested on a private network, in the engines of Chrome, Safari and Firefox | The first public community |
| Writing without an account | **Continue without email** makes a key and saves it in a file. The same key works in both apps, and can get an account later | **Built** in both apps | |
| Decentralized Forum (`#forum`, [BSIP-19](https://github.com/bitsocialnet/BSIPs/blob/master/BSIPS/bsip-19.md)) | 10 open sections (`/books/`, `/research/`, `/music/`, `/film/`, `/images/`, `/software/`, `/sources/`, `/preservation/`, `/requests/`, `/meta/`) where independent Bitsocial communities compete with no global admin; live community browsing (`#forum/c/<addr>`), canonical thread links (`#forum/c/<addr>/t/<cid>`), general & file-linked topics, flairs, two-way Archive File Cards, top-3 Source merging, change-of-winner notices, and a page about the Curator Pass | **Built** in both apps, with shipped local sections, live BSIP-18 nomination discovery, and optional `corepack yarn directories:export` | First public candidate communities for the 10 sections before deploying `peoples-archive.org` |
| Finding and judging sources | **Sources → Discover** with new and top sources, votes and a discussion for each, updates that keep both, magnet links and RSS feeds in **Add a source**, and **How it works** on the Sources page | **Built** in both apps. Tested on a private network. [Details](docs/sources-launch-plan.md) | The first public community |
| Our own pass and voting ([BSIP-18](https://github.com/bitsocialnet/BSIPs/blob/master/BSIPS/bsip-18.md)) | `CPASS` ERC-5192 balance check, canonical DAG-CBOR contest CID/topic derivation, EIP-712 `Ballot` signing, and live `@bitsocial/pubsub-voting` gossipsub tallies & nominations over the Bitsocial node | **Built** in both apps, shown at the top of the Forum, on the profile page and in a Forum tab of its own. **Vote** works once a pass contract is set (configurable contract/RPC for testnet/mainnet; verified in two-peer pubsub tests) | The page to buy it is built too, and shows once the contract's address is set. Tom deploys the MintPass `CPASS` contract (see [proposals.md](research/proposals.md#3-the-peoples-archive-pass)) and finalizes BSIP-19 tally rules (Decision 4) |
| Bringing a collection back | Download a verified copy of any collection, and share it again under your own key when whoever shared it is gone (with Kubo IPFS pinning on Mac) | **Built** in both apps and `corepack yarn indexer` | |
| Open-access catalogues & sharding | `catalogue/4` direct open-access HTTPS locators with SHA-256 & DOI search, sharded collections (`collection.json`) whose parts can be picked in **Add a collection**, and importers for Gutenberg, OPDS 1.2/2.0, OpenAlex, arXiv, and DOAB | **Built** in both apps and `corepack yarn catalogue:import` | |
| Reports and rules | Report one book to the community that its collection came from, and a short policy for our defaults | **Report flow built** in both apps; policy waits on review | Legal advice on the policy |
| Installers | A signed Mac app, then Windows and Linux | Not started | An Apple Developer ID |

## Rules we have settled

### Accounts and profiles

- Searching, downloading and reading never need an account, a profile or a pass.
- **Whoever wants to write signs up with a Bitsocial account**, the same one as in every other Bitsocial app. Forge runs it by default, and people can name another service. Tom decided this on December 29, 2026. Until then the plan was to launch without email.
- **Nobody has to use it.** A key alone is enough to write. A profile can live on somebody's own node or Mac, and move there later with the key. The app offers a copy of the key right after sign-up, because nobody can reset a forgotten password.
- **The app says who runs the account service, and that it could turn somebody away.**
- **No temporary profiles.** The app never makes up an identity for someone. Sharing a book works without a profile, and no name appears for it.
- Before someone makes a profile or shares a book, the app says what others can see, including the IP address, and how to show less.
- A profile shows when it was last online. Followers' apps keep and pass on its last version.
- The web app cannot run a profile by itself. It can have one on an account service or on somebody's own node, and open any.
- A profile's picture is on a site of its owner's choice, which sees who looks at it. So only the profile itself shows it, and everywhere else people have a letter in a circle.

### Communities, directories and passes

- **Each Bitsocial client has its own default communities, directories and pass**, so that groups of users don't mix too much. Any community can still be opened by its address from any client.
- **Only the People's Archive pass counts in our directories.** It is for voting, and for posting without a captcha in communities that accept it. It never changes searching, downloading, reading, speed or the order of results.
- **The pass pays for the work of Tom and Rinse**, through the Safe they already use for .bso fees. That Safe is theirs and not Forge's. A lawyer looks at this before anything is deployed. When the pass goes on sale, the app says next to the price where the money goes, with the address of the Safe.
- The namespace uses [format 1 of BSIP-19](https://github.com/bitsocialnet/BSIPs/blob/master/BSIPS/bsip-19.md#format-1), with **no required dependency on `bitsocialnet/lists`**. Starter slots ship inside the app and discover nominated communities directly over live BSIP-18 (`@bitsocial/pubsub-voting`) gossipsub topics; anyone can also add third-party BSIP-19 HTTPS directory sources in-app or export static files with `corepack yarn directories:export`.
- **The app reads lists from the first three communities in a slot, in rank order, and merges them.** Losing the winner then costs no books. A community that cannot be reached is skipped for new lists, and its last verified lists stay searchable.
- The slot still opens one community, the winner, for reading and writing posts. Links and subscriptions name a community by its address.
- Votes are shown from day one. They do not pick the winner until BSIP-19 settles how a live count becomes a ranking.

**Merging is a rule of this app, not an addition to BSIP-19.** BSIP-19 defines which community a slot opens, and that does not change here. If a second app wants the same behaviour, propose it for the BSIP then. BSIP-19's table of namespaces will need a line for this app either way.

### Search and connections

- **Search stays on the reader's own device.** There is no search server, and we will not add one.
- The app never depends on one router, tracker or provider. It uses several, [says who runs them](profiles/README.md#who-helps-computers-find-each-other), and lets readers change them.
- The app never adds an indexer, tracker or community by itself. eMule's lists that grew by themselves [filled up with spies](research/file-sharing-apps.md#emule-ed2k-and-kad).

### Books

- Our own list has only works that may be shared. A work needs its source library's public-domain mark **and** a publication year up to 1930. The mark alone is not enough: the Internet Archive puts it on [a 1982 children's *Frankenstein*](https://archive.org/details/frankensteinorm00brangoog).
- A book is also left out when its record contradicts its year. A wrong year with nothing to contradict it still gets through, so reporting a listing has to work before launch.
- The cutoff follows United States law and moves forward each January 1. Other countries differ, and the app says so.
- No import of the Anna's Archive, LibGen, Z-Library or Sci-Hub collections.

### Moderation

- A community moderates the lists posted in it. This works today, but it removes a whole list, not one book.
- **Report a problem** on a book goes to whoever shared its collection and to the moderators of the community it came from.
- An indexer removes one book by publishing a new version with that book marked as withdrawn. The app then hides it. This works today.
- We publish a short policy for what we choose ourselves: the slots, the first rankings, and any community or indexer we run. It says how to report a listing, ask for a removal and appeal. Tom takes this to a lawyer before launch.
- Also for the lawyer: Google's scans open with a page that asks for non-commercial use and for the notice to stay in place. The app does not change the files.

## Decisions still open

1. **Which Forum sections?** Shipped starter sections are 6 media sections (`/books/`, `/research/`, `/music/`, `/film/`, `/images/`, `/software/`) plus 4 mission sections (`/sources/`, `/preservation/`, `/requests/`, `/meta/`), exportable via `corepack yarn directories:export`. Confirm final section set before mainnet `CPASS` voting starts.
2. **What does the pass cost?** It is called People's Archive Curator Pass. [Proposed](research/proposals.md#3-the-peoples-archive-pass): symbol `CPASS`, and $30 a year or $60 for three. None of this can change after deployment.
3. **Who runs the first communities and indexers?** Launch needs at least two indexers run by different people.
4. **How do votes become a ranking?** Open in BSIP-19.
5. **Who runs routers, trackers and seeders besides the ones we found?** All five routers and one of the two trackers are behind Cloudflare. Before launch we want one router and one tracker without it, and at least two seeders, each run by someone else and none on Forge servers.

## Known limits

- **Browsers can't reach most homes.** Without a seeder, a community or profile on a home computer opens in the Mac app at best, and nobody can write there from a browser. Two homes behind different routers are untested.
- **A lost key is gone.** Without an account, whoever clears their browser's data and has no copy loses their name for good. With one, a forgotten password does the same. The app says so and offers the file.
- **Readers can't hide someone.** Only a community's moderators can take a message down.
- **Old notes don't move** when a profile goes to another computer or service. pkc-js cannot export a community yet. [What else we would change there](profiles/README.md#what-works-today-and-what-needs-pkc-js).
- **With archive.org offline, the Mac app can take a file from browsers only if one of them first got it from a Mac app.** BitTorrent moves whole pieces, and the first and last piece also hold bytes of other files. Browsers pass each other the file alone through [a small extension](src/web/exchange.ts), which libtorrent does not know.
- **PDFs are slow in the browser.** archive.org lets a page read them only through a slow route, about 50 KB/s in our checks, and the web app stops at 256 MB. The Mac app has neither limit.
- **Some formats can't be checked.** Of 219 books we looked at, every torrent had the PDF and plain text, about two in three had DjVu, and about one in 15 had EPUB. The app only offers what the torrent contains, because archive.org makes the other files on request and nothing proves they are right.

## Order of work

1. ~~The catalogue, downloads, formats, covers, public indexers, offline use, mirrors, and self-hosted profiles.~~ Done on December 27, 2026.
2. The first test on the public network: one community, one indexer and one profile, with a seeder that is not on a Forge server. **Next, after Tom's approval.**
3. ~~Writing about books from the Mac app and the web app.~~ Done on December 27, 2026.
4. ~~Directories, live BSIP-18 pass voting client, indexer takeover/mirroring, sharded OA collections, and reports.~~ Software done on December 27, 2026; waiting on `CPASS` contract deployment and legal policy review.
5. ~~Rename Collections → Sources, full Bitsocial Forum with 10 competing sections & two-way Archive File Cards, About & FAQ pages, research archive (`annas-blog-and-lessons.md`), and privacy-sanitized Vercel Analytics (`vercel.json`).~~ Built on December 29, 2026; holding production deploy until initial Forum communities are ready.
6. ~~Bitsocial accounts, a profile entry in the menu, and a page for the Curator Pass.~~ Built on December 29, 2026; sign-up works once Forge RPC is public.
7. Launch first public Forum communities & Sources, deploy `peoples-archive.org` (Cloudflare DNS + Vercel), ship signed installers, legal policy, and swarm-health / “allocate space to rare torrents” preservation tools.

Announce it when a stranger can install the app or open the site, find a book, read it, make a profile and reply to someone.

Later: ideas from [older file-sharing apps](research/file-sharing-apps.md#what-to-copy), such as upload queues that take turns and shelves that a reader can choose to show.

## Outside this repository

These need approval each time: `bitsocialnet/lists`, the BSIPs, `bitsocialnet/mintpass`, issues for pkc-js, deploying a pass contract on any network, and running a public community, indexer, profile, router, tracker or seeder.
