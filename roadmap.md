# Roadmap

What the first public version contains, what is built, and what each part waits on. Update this file in the change that finishes or reshapes an item.

Last reviewed December 27, 2026.

**Launch means the Mac app and the web app together, as a beta, with sign-up, profiles, directories and passes from day one.** Tom decided this on December 27, 2026. The first piece of work is the public network with public-domain books.

## In the launch version

| Part | What it does | State | Waits on |
| --- | --- | --- | --- |
| Public-domain catalogue | Search the Internet Archive's scanned books published up to 1930 | **Built.** [1,394,827 books](catalogue/README.md), included in the app | |
| Signed large catalogues | Get that list, and its updates, from any indexer instead of from an app update | Format built, publishing not started | A public community and indexer |
| Public downloads | Get a book from other readers, or from its source library when nobody else has it | **Built** for PDF and plain text on the Mac, and for plain text in browsers. Not yet tested with outside readers | A tracker for browsers that we can rely on (decision 6) |
| Bitsocial node in the app | Connect without setting up a node | Not started | |
| Sign-up ([BSIP-26](https://github.com/bitsocialnet/BSIPs/blob/master/BSIPS/bsip-26.md)) | Email and password, with a key the service cannot read | Not started. Forum, Seedit and GitCommons share code for it. | Public Forge RPC |
| Profiles ([BSIP-14](https://github.com/bitsocialnet/BSIPs/blob/master/BSIPS/bsip-14.md)) | One page per person, online when their computer is off | Not started | Public Forge RPC |
| Directories ([BSIP-19](https://github.com/bitsocialnet/BSIPs/blob/master/BSIPS/bsip-19.md)) | Slots such as `/fiction/` that communities compete for | Not started | The list of slots, and approval to change `bitsocialnet/lists` |
| Pass voting ([BSIP-18](https://github.com/bitsocialnet/BSIPs/blob/master/BSIPS/bsip-18.md)) | Pass holders vote on each slot | Not started | A pass on Ethereum mainnet, and decisions 2 and 4 below |
| Posting | Write and reply from the app | Not started | Sign-up |
| Taking over an indexer | Continue a catalogue that went offline, in one click | Not started | Sign-up |
| Web app | The same interface in a browser | **Search, downloads and sharing built.** It uses the Mac app's interface. Not published | Decision 6 below, and sign-up |
| Reports and rules | Report one listing, and a short policy for our defaults | Not started | Legal advice on the policy |
| Installers | A signed Mac app, then Windows and Linux | Not started | An Apple Developer ID |

## Rules we have settled

### Accounts

- Searching, downloading and reading never need an account.
- Posting, voting, publishing a catalogue and being shown as someone who keeps a book do. Sign-up appears at the first of these.
- **No temporary profiles.** The app never makes up an identity or a keeper for someone who has not signed up. Sharing a book without an account works, but no name or profile appears for it.
- People with their own key or their own node can use that instead of an email account.

### Directories

- The namespace uses [format 1 of BSIP-19](https://github.com/bitsocialnet/BSIPs/blob/master/BSIPS/bsip-19.md#format-1). Rankings live in `bitsocialnet/lists` and a copy ships inside the app, so slots open when GitHub does not.
- **The app reads catalogues from the first three communities in a slot, in rank order, and merges them.** Losing the winner then costs no books.
- The slot still opens one community, the winner, for reading and writing posts. Links and subscriptions name a community by its address.
- A community that cannot be reached is skipped for new catalogues. Its last verified catalogues stay searchable.

**Merging is a rule of this app, not an addition to BSIP-19.** BSIP-19 defines which community a slot opens, and that does not change here. Reading catalogues from the next two is ordinary reading by address, and it only makes sense where communities publish lists that can be combined. Two boards cannot be merged that way. If a second app wants the same behaviour, propose it for the BSIP then. BSIP-19's table of namespaces will need a line for this app either way.

### Voting

- Votes are shown from day one. They do not pick the winner until BSIP-19 settles how a live count becomes a ranking. 5chan works this way today.

### Books

- Only works that may be shared. A work needs its source library's public-domain mark **and** a publication year up to 1930. The mark alone is not enough: the Internet Archive puts it on [a 1982 children's *Frankenstein*](https://archive.org/details/frankensteinorm00brangoog).
- A book is also left out when its record contradicts its year. A wrong year with nothing to contradict it still gets through, so reporting a listing has to work before launch.
- The cutoff follows United States law and moves forward each January 1. Other countries differ, and the app says so.
- No import of the Anna's Archive, LibGen, Z-Library or Sci-Hub collections.

### Moderation

- A community moderates the catalogues posted in it. This works today, but it removes a whole catalogue, not one book.
- **Report this listing** goes to the indexer that published the listing and to the moderators of the community it came from.
- An indexer removes one book by publishing a new revision with that book listed as withdrawn. The app then hides it, even if an older copy of the catalogue is on disk.
- We publish a short policy for what we choose ourselves: the slots, the first rankings, and any community or indexer we run. It says how to report a listing, ask for a removal and appeal. Tom takes this to a lawyer before launch.
- Also for the lawyer: Google's scans open with a page that asks for non-commercial use and for the notice to stay in place. The app does not change the files.

## Decisions still open

1. **Which slots?** `/fiction/` and `/papers/` are the examples so far. The first catalogue covers every subject, so it needs a general slot such as `/books/`, or has to be split.
2. **Who votes?** The suggestion is to accept either a 5chan Pass or Seedit Gold, and not to sell a People's Archive pass. The voting library accepts [any one of several passes](https://github.com/bitsocialnet/pubsub-voting#readme).
3. **Who runs the first communities and indexers?** Launch needs at least two indexers run by different people.
4. **How do votes become a ranking?** Open in BSIP-19.
5. **Which account service does the app use by default?** Forge, with a way to choose another, is the pattern in the other apps.
6. **Who runs the tracker for browsers?** Browsers get plain text from each other, from the Mac app and from archive.org over [WebTorrent](https://webtorrent.io). They find each other through [two public trackers](src/lib/network.ts) run by other people, who can see each reader's IP address and the torrent IDs they ask for. Before launch we should run one of our own, and keep the public ones as a backup. A mirror can name its own with `VITE_TRACKERS`.

**Known limit.** With archive.org offline, the Mac app can take a text from browsers only if one of them first got it from a Mac app. BitTorrent moves whole pieces, and the first and last piece also hold bytes of other files. Browsers pass each other the text alone through [a small extension](src/web/exchange.ts), which libtorrent does not know.

**PDF in the browser.** archive.org lets a page read a PDF only through a slow route (about 50 KB/s in our checks) and without partial reads. The Mac app has neither limit.

## Order of work

1. ~~Public-domain catalogue and public downloads.~~ Done on December 27, 2026.
2. A Bitsocial node inside the Mac app, signed large catalogues, and the first public community and indexer. **Next.**
3. Sign-up, profiles, posting and taking over an indexer.
4. Directories, voting and reports.
5. Links to a single book. The web app's interface, search, downloads and sharing were done on December 27, 2026.
6. Installers, policy, and a test with people outside the project.

Announce it when a stranger can install the app or open the site, sign up, find a book, read it and reply to someone.

## Outside this repository

These need approval each time: `bitsocialnet/lists`, the BSIPs, Forge RPC releases, deploying a pass contract, and running a public community or indexer.
