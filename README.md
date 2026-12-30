<h1 align="center">
  <a href="#try-it-on-a-mac">
    <picture>
      <source media="(prefers-reduced-motion: no-preference)" srcset="docs/readme/peoples-archive.svg#open">
      <img src="docs/readme/peoples-archive.svg" alt="People’s Archive" width="100%">
    </picture>
  </a>
</h1>

<p align="center"><em>An archive kept by the people who use it. No owner, no central server.</em></p>

<p align="center">
  <strong><a href="#try-it-on-a-mac">Try it on a Mac</a></strong> ·
  <a href="#try-it-in-a-browser">Try it in a browser</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#what-has-been-tested">What has been tested</a> ·
  <a href="#what-is-missing">What is missing</a> ·
  <a href="#research">Research</a>
</p>

> [!WARNING]
> **Pre-release (alpha) — under active development.** This project has not launched yet. There is no public community, hosted web app or signed installer yet, and formats or settings may still change. See [What is missing](#what-is-missing) and the [roadmap](roadmap.md).

[![The home page of People’s Archive. Tabs for books, research, music, film, images and software run down the side. Below the search box is a link for each kind with the number of files, then a row with a book, a paper, a record, a film, a photograph and a program.](docs/readme/home.webp)](#try-it-on-a-mac)

People’s Archive is an app for finding, checking and keeping files that should not disappear: **books, research, music, film, images and software.** The files come in signed **Sources**, and anyone can make and share one. Search runs on your own computer. The files come over BitTorrent from anyone who still has them. People coordinate, discuss editions, and share sources in a decentralized **Forum** powered by [Bitsocial](https://bitsocial.net).

**What works today.** The Mac app and the web app search 1.39 million public-domain books, plus every Source you add, and download from them. Both include an offline-capable web client, **About** and **FAQ** pages, **Sources** management (from links, files, torrents, or Bitsocial communities), and a **Forum** with 10 competing sections, live community browsing, general and file-linked discussions with Archive File Cards, and profiles. One Bitsocial account works here and in every other Bitsocial app. Sharing, Forum discussions, accounts and profiles are tested on private networks so far.

**What to expect.** Books are the only large collection yet. The other kinds start with a sample of 36 well-known files, and grow with the collections people make.

## A Page for Every Kind of File

| Research | Music |
| :---: | :---: |
| ![Famous papers drawn as printed pages. Einstein’s Time, Space, and Gravitation is selected.](docs/readme/paper.webp) | ![Early recordings drawn as records in their sleeves. Crazy Blues by Mamie Smith is selected.](docs/readme/music.webp) |
| **Film** | **Images** |
| ![Early films, each a frame on a strip of film. A Trip to the Moon is selected.](docs/readme/film.webp) | ![Photographs and paintings in their own proportions. Earthrise is selected.](docs/readme/image.webp) |

Books and **Software** have pages too, and one search covers them all. Each kind has its own shape, so you can tell a recording from a paper at a glance.

**Public domain highlights** is the first source with every kind: papers by Einstein and Du Bois, *Crazy Blues*, *A Trip to the Moon*, *Earthrise* and the Apollo 11 guidance code. Add it from any empty page or under **Sources**. In a browser, recordings, films and pictures play right on their page if the browser can open the format. On a Mac, your own programs open them.

## 1.39 Million Books to Start With

[![A search for Jane Austen showing 253 books with their covers. The 1894 Pride and Prejudice with the peacock binding is selected, with a Read button, its formats and their file sizes.](docs/readme/library.webp)](#try-it-on-a-mac)

This is the collection that comes with the app: a [catalogue](catalogue/README.md) of scans from the Internet Archive that are out of copyright in the United States. Results appear as you type, and your searches never leave your computer.

**Read** opens a book right in the app. You can also download it in the format you like. Every book has a PDF and plain text, about two in three have DjVu, and some have EPUB. The app asks other people first, then archive.org for the pieces nobody else has. Every piece is checked against the torrent in the catalogue, so it does not matter who sent it. If the archive changes or removes a book, people who kept the listed version can still pass it on.

Covers are links to archive.org's own pictures, like images on any website. None are stored in this project. Files without a useful picture get a cover drawn by the app, and so does every file if you hide covers in **Settings** or archive.org is down.

## Add Files from Anywhere

**Sources** lists everything you search. The Internet Archive's books are one source, and [Project Gutenberg's](catalogue/README.md#project-gutenberg) 30,570 classics and the [highlights](catalogue/README.md#public-domain-highlights) are one click away. **Add a source** has one box for everything else. It takes:

- **A link** to a list, a folder or a single file on any website.
- **A file:** a `.torrent`, or a list as libraries publish it, such as OPDS, CSV or JSON. In the Mac app, also a folder of your own files.
- **A magnet link.** The app asks the people who share it which files are in it. In a browser, only people whose program supports WebTorrent can answer.
- **An RSS feed** of a torrent site. It becomes a source of its own, and the app adds new files as the site lists them. Most of these sites don't let web pages read their feed, so this mainly works in the Mac app.
- **The address of a [Bitsocial](https://bitsocial.net) community,** to pick from the sources people share there.

The files are in your search right away, each under its own kind. You need no name, no account and no permission, and nobody else sees what you add. You can turn off, reorder or remove every source, including the one that comes with the app.

**New sources find you.** When somebody shares one in a community that you follow, it shows up under **Sources → New in your communities**, and you choose **Add** or **Hide**. The app never adds one by itself, so nobody can fill your search with spam.

**Discover what others share.** **Sources → Discover** shows new and top sources from the communities in the Forum. Anyone with a name can vote for a good one, and write below any of them when something is wrong. An updated source keeps its votes and comments. The number comes from the community, so it is only as honest as whoever runs that community.

**Share it with others** when you want to. That posts the source in a community under a name you make once. To do it from the command line, or for a very large list, follow the [guide for sharing a source](indexers/README.md).

## When a Collection Goes Offline

**What happens to the files when an archive disappears?** Start the trial in the app and it happens in front of you. First Editions shares a collection with *Frankenstein* in it and shuts down for good. Its name stays in the list. So does the book, because another collection kept a copy. Find it, check it against its signed record and read it offline.

![The trial, showing three covers. The 1818 Frankenstein is selected, with two collections listing it, its file size, a BitTorrent download button and the first message about it.](docs/readme/covers.webp)

Whoever shares a collection signs it, and anyone can share another, so no single person is the archive.

![The Collections page during the trial. First Editions is drawn as an empty outline and marked Unavailable. Northstar Library and Riverbank Books are available with two editions each.](docs/readme/collections.webp)

First Editions is gone. Its signed announcement is still on Bitsocial, but nobody has its list. Between them, the other two still list all three books.

The app keeps every collection you add, also offline. When whoever shared one is gone, **Bring it back** shares your copy again under your own name. **Share this book**, or film, or recording, does the same for a file you have downloaded, for up to 24 hours, so the next person can get it from you.

## What People Say

**Is this the right *Frankenstein*?** Mary Shelley published it in 1818 and revised it in 1831. Many listings do not say which text you are getting. Somebody who knows can answer once, and the answer stays with the edition.

![The Conversation layout in the dark Pine theme. One person asks which text this is and says it is the 1818 one. Another replies that the 1831 text is the revision, with a link to that edition.](docs/readme/conversation.webp)

It works the same for any file. A post that links to an exact edition appears beside it, even if the thread began under another one. The posts are normal Bitsocial posts, so nobody needs this app to write one. **For a file at archive.org, link to its page there.** For a file that is only in a torrent, put the torrent’s magnet link in the text. In a [separate experiment](cross-app/README.md), corrections written in Seedit and 5chan reached the right edition this way.

Every message is signed. The app checks the signature and shows part of the author’s key next to the name they chose.

**To write one yourself,** open the **Forum** (`#forum`) or add a community on any file’s page. The Forum organizes discussions into 10 open sections (`/books/`, `/research/`, `/music/`, `/film/`, `/images/`, `/software/`, `/sources/`, `/preservation/`, `/requests/`, `/meta/`) where independent Bitsocial communities compete without a global moderator. You can open any community live by its `.bso` or `12D3KooW` address, start general or file-linked topics with embedded Archive File Cards, and reply in flat chronological threads. Your first post asks you to sign up, log in, or continue without email.

The app reads a whole community at once, so it never tells anyone which file you are looking at.

## A Profile Nobody Can Take Away

![The profile page. A test profile called Ada has a few lines of introduction, the date it was made and two notes. Below are the messages it wrote in the Forum.](docs/readme/people.webp)

**Profile** is above Settings in the menu. It has your name, a picture, a few lines about you, the date you joined, your notes and what you wrote in the Forum. You need one to write, never to search, read or download.

**Sign up** makes a Bitsocial account with an email and a password. It works in every Bitsocial app, so if you have one from another app, log in with it. Your key is made on your device and stored locked with your password. The service never gets the password or the open key.

[Bitsocial Forge](https://bitsocialforge.com), a company, runs that service by default. It can't change what you wrote, but it could turn you away. **So keep a copy of your key.** With it you can move your profile to your own Bitsocial node or your Mac, and keep your name, your address and your followers. You can also name another account service, or choose **Continue without email** and use only the key.

People who follow you in the Mac app keep your last version and pass it on, also while your computer is off. The app says what others can see, including your IP address, and how to show less. The [profile guide](profiles/README.md) covers all of it, and what does not work yet.

## Keep It Alive

- **Install the web app.** It opens without a connection, and also after its website is gone.
- **Host a mirror.** The site is a folder of plain files, about 110 MB with the list of books. The app can save it for you, and the [mirror guide](MIRROR.md) says where to put it.
- **Share a collection,** or the files you have.

## Make It Yours

Open **Settings** (**⌘,**) to choose how you browse. Changes show at once.

| List with filters, top bar, Oxblood | Shelves, sidebar, Bronze |
| :---: | :---: |
| ![Search results with filters for messages, collection and author](docs/readme/list.webp) | ![One large book above a shelf for each collection](docs/readme/shelves.webp) |
| **Table, top bar, Slate** | **A theme of your own** |
| ![A table of editions with the chosen book’s details below](docs/readme/table.webp) | ![The theme editor with a name and five colours](docs/readme/theme.webp) |

- **Five layouts:** Covers and details, Conversation, List with filters, Table and Shelves.
- **Three navigation styles:** a narrow sidebar, a wide sidebar with numbers or a top bar. The button above the sidebar switches between narrow and wide.
- **Eight themes,** each light and dark: Lapis, Oxblood, Ink, Pine, Stone, Slate, Bronze and Porphyry.
- **Your own themes.** Pick five colours. If text would be hard to read, the app strengthens it.

## Try It on a Mac

You need Apple silicon, macOS 15 or newer, Node 24.2 or newer, [uv](https://docs.astral.sh/uv/) and [Kubo](https://github.com/ipfs/kubo#readme) 0.43.2. There is no installer, so the app is built from this checkout.

```sh
brew install uv kubo
corepack yarn install
corepack yarn electron
```

This builds the app in `local/desktop/` and opens it.

The build includes the public-domain catalogue once you have [made it](catalogue/README.md), which takes about 15 minutes. Without it, the app starts empty.

**Get a real book.** Search for a title or an author and press **Read**, or choose a format and press **Download**. The book is then under **On this Mac**, also offline. Other people and archive.org can see your IP address.

**See the other kinds.** Open **Music** and choose **Add “Public domain highlights”**. The other five pages then have something in them. The build includes it once you have run `corepack yarn catalogue:highlights`, which takes a few seconds.

**See a collection disappear.** This part runs entirely on your Mac.

1. Open **Collections**, choose **Try it** under **See how it survives**, then **Start private trial**. Three collections start on your Mac, and the first one shuts down.
2. Look at **Collections** again to see which ones are left.
3. In **Books**, search for `Frankenstein 1831`. The trial’s books come first. **Technical details** shows the key of whoever shared it, the signed post and the expected file hash.
4. Choose **Download with BitTorrent**, then **Read book**.

The trial needs a [few more tools](desktop/README.md#set-up-the-private-trial). It uses temporary keys and three public-domain texts from Project Gutenberg. The [desktop guide](desktop/README.md) covers every step, and how to connect your own Bitsocial node.

## Try It in a Browser

```sh
corepack yarn install
corepack yarn start
```

This opens `https://peoples-archive.localhost`. The 100,000 most used books load first, about 7 MB, and you can load the rest from the bottom of the page. The search runs inside the browser, so nobody else sees it.

It has the same pages, layouts, themes and settings as the Mac app, and you can write about files in it. It has no trial, and cannot run a profile by itself: that takes an account, your own node, or the Mac app.

**Read** and **Download** get a file from other people over [WebTorrent](https://webtorrent.io), or from archive.org when none of them has it. The file is checked against the torrent in the catalogue, then kept in the browser. You can read text and PDF, play recordings and films and look at pictures there, also offline, and save any format as a file. You share it for as long as the page stays open, if you choose to.

| | Browser | Mac app |
| --- | --- | --- |
| Formats | All, up to 256 MB a file | All, up to 2 GB a file |
| Opens by itself | Plain text, PDF, and the sound, video and pictures your browser can play | Plain text. Other programs open the rest |
| Large files from archive.org | Often slow, and some are cut off | Fast |
| Files from other collections | Only from people whose program supports WebTorrent | From any BitTorrent program |
| Communities and profiles on a home computer | [Only with help from a seeder](profiles/README.md#in-a-browser) | More often |

Browsers and the Mac app can give each other files. They find each other through two public WebTorrent trackers that other people run. Those trackers, archive.org and the people you connect to can see your IP address and which file it is about. [Who runs what](profiles/README.md#who-helps-computers-find-each-other), and you can change it.

## How It Works

| | One website | People’s Archive |
| --- | --- | --- |
| Catalogue | A database on the operator’s servers | Signed collections from independent people, fetched over IPFS or from any website |
| Search | Runs on the website | Runs on your computer |
| Files | The operator’s servers and mirrors | BitTorrent peers who keep a copy |
| Discussion | Accounts and comments on that site | Bitsocial communities, shared with apps such as Seedit and 5chan |
| Trust | You trust the domain | You check signatures and file hashes |
| Running costs | Servers paid for by donations or memberships | No central server. People who share collections and run communities use their own computers |
| If the operator disappears | Search stops, and someone has to rebuild it from backups | Other collections stay, and anyone can share the next one |

The app checks every download against the hashes in its catalogue, and checks the file again each time you open it. A signature proves who published a record. It cannot prove the record is right, so the app always shows which collection it came from.

A file still needs someone to keep it. If nobody has a copy, the catalogue can say exactly which file is missing but cannot bring it back.

## What Has Been Tested

| Experiment | What was taken away | What still worked |
| --- | --- | --- |
| **[Desktop app](desktop/README.md#what-survived)** | All three publishers and every original seed | A second copy of the app, starting empty, found the signed catalogue and downloaded the 1831 *Frankenstein* from the first reader. [Recorded run](desktop/example/acceptance.txt) |
| **[Discussion across apps](research/cross-app.md)** | Both original communities | Posts from Seedit and 5chan were still matched to the right editions, by this project’s reader and by an independent library app. [Recorded run](cross-app/example/session.txt) |
| **[New curator](research/handoff.md)** | The original publishers and their communities | A Mac and a fresh Linux virtual machine recovered the catalogue from a surviving peer. A new curator added the 1831 edition, and readers could accept or refuse it. [Recorded run](handoff/example/session.txt) |

Every test ran on one physical Mac with temporary identities. In the desktop test the directory community, private DHT routers and two pinned catalogues stayed up. The tests show that recovery works, not that anyone outside this project is keeping copies yet.

You can replay two of them in a browser without installing anything. Download [cross-app/index.html](cross-app/index.html) to follow the discussion before and after the shutdown, or [study/index.html](study/index.html) to compare editions in an earlier search study.

## What Is Missing

- **A public community.** Someone has to run the first one, on a computer that stays on. Sharing sources, Forum discussions and profiles are tested on private networks only.
- **Accounts for everyone.** Sign-up is built, but the service behind it is not open to the public yet. Until then, **Continue without email** works.
- **Populated Forum sections.** The 10 BSIP-19 Forum sections (`/books/` through `/meta/`) and BSIP-18 voting are built into the Forum UI; rankings populate once the first public candidate communities launch and the pass contract is [deployed](research/proposals.md#3-the-peoples-archive-pass).
- **Seeders.** Browsers can't connect to most home computers. A few people with servers have to run a [seeder](profiles/README.md#in-a-browser).
- **Large collections of the other kinds.** Research, music, film, images and software have 36 files between them. Anyone can make a collection, and we only list public-domain ones ourselves.
- **More people sharing.** In our tests every public file came from archive.org, because nobody else was sharing it. **Share** on a file’s page changes that one file at a time.
- **Routers and trackers that don't share a company.** All five routers and one of the two trackers are behind Cloudflare.
- **Other platforms.** Windows and Linux are not built.
- **Independent people.** No one outside the project has shared a collection, and [no study with readers](research/field-study.md) has taken place.

## FAQ

### Is this Anna’s Archive?

No. [Anna’s Archive went offline on December 16, 2026](research/annas-archive.md), and this project has no connection to its team, files or servers. It starts from the same question: how can a library outlive the people who run it? It is also meant for every kind of file, not only books and papers.

### Is it legal?

People’s Archive is software, like a BitTorrent client. Whether you may share a file depends on the file and on where you live. The built-in catalogue lists only books that the Internet Archive marks as out of copyright and dates to 1930 or earlier, which is the United States rule. [Mistakes are possible](catalogue/README.md#which-books), and other countries differ. The [highlights](catalogue/README.md#public-domain-highlights) are public domain in the United States too. This repository contains none of the files. Whoever makes a collection chooses what to list, and each community moderates its own posts.

### Do I need an account, a wallet or a token?

No. Searching, downloading and reading need none of them. To write, you sign up with an email, or continue without one and keep a key yourself. A wallet is only for the [Curator Pass](research/proposals.md#3-the-peoples-archive-pass), which votes on the Forum's sections and is not on sale yet.

### Why does voting cost money?

To keep votes from being spammed. Anyone can make a thousand wallets for free, so with free votes one person could outvote everybody else. The Curator Pass puts a price on each vote, and the money is a donation to the two developers of this app, Tom and Rinse. It gives no advantage in searching, downloading or reading. The app is [open source](LICENSE), so anyone can make a version with another pass, or with none.

### Can it be taken down?

Parts of it can. A website or its domain can be taken, a community can remove a post and a collection can go offline. The others carry on, and the app and the collections you already have keep working offline. New downloads need archive.org or at least one person who still shares the file. If all routers and trackers disappeared at once, people would need new ones to find each other, and you can enter those in **Settings**.

### Can other people see what I open?

Search stays on your computer. Downloading or sharing over BitTorrent shows your IP address to other peers, as in any BitTorrent client. The app also contacts archive.org for files and covers, which shows it what you look at. You can hide covers. The web app also contacts two WebTorrent trackers, and a Google server that tells your browser its public address. When you add a community or open a profile, the servers that look it up see your IP address and what you asked for. A profile's picture is on a site that its owner chose, which sees it as well. The computers that carry a message you write see your IP address too. In the trial, every peer is on your own Mac.

## Development

| Folder | What is in it |
| --- | --- |
| [catalogue](catalogue/README.md) | The Internet Archive, Project Gutenberg and highlights collections, the `catalogue/4` format, and importers for lists that libraries publish |
| [directories](directories/) | Topics: BSIP-19 directory slots, sources for them, and BSIP-18 `CPASS` voting |
| [indexers](indexers/README.md) | The tool and guide for sharing, copying and continuing a collection, and how the apps read one. The code calls whoever shares one an indexer |
| [profiles](profiles/README.md) | Profiles, with an account, on somebody's own node or on their Mac |
| [talk](talk/) | Messages about files: which file one is about, the key that people write with, and sending them |
| [src](src/) | The interface, shared by the Mac app and the web app |
| [desktop](desktop/README.md) | The Mac app: Bitsocial discovery, BitTorrent workers, private trial and tests |
| [protocol](protocol/) | Signature checks for Bitsocial records, and publishing for the tests |
| [cross-app](cross-app/README.md) | The discussion experiment with Seedit, 5chan, Forum and the Bitsocial Indexer |
| [handoff](handoff/README.md) | The signed catalogue and the change of curator |
| [study](study/index.html) | The earlier offline search study |
| [research](#research) | Findings, comparisons and design notes |

The interface uses React, Vite and strict TypeScript, like the other Bitsocial apps. The Mac app shows it in a sandboxed Electron window, with a Python and libtorrent worker for transfers.

| Command | What it does |
| --- | --- |
| `corepack yarn start` | Opens the web app at `https://peoples-archive.localhost` and reloads it as you edit |
| `corepack yarn electron` | Builds the Mac app and opens it |
| `corepack yarn build` | Writes the web app to `build/` |
| `corepack yarn test` | Runs the tests that need no network |
| `corepack yarn test:web` | Downloads and shares files between real browsers and the Mac app’s worker, all on this Mac. Needs `electron:build` first |
| `corepack yarn test:offline` | Turns the website off and checks that the installed app and a mirror still work |
| `corepack yarn test:profiles` | Runs profiles on several nodes on this Mac, with their owners going offline |
| `corepack yarn test:talk` | Writes, answers and deletes messages in Chrome, on a phone-sized page and in the Mac app, all on this Mac. Needs `electron:build` first |
| `corepack yarn test:collections` | Adds collections in Chrome from links, files and the suggestion, downloads a copy, makes a name to share one, and checks the topics page. Also fails if technical terms show up before a click |
| `MINTPASS=../mintpass corepack yarn test:pass` | Buys and renews the Curator Pass in Chrome from the real contract, on a chain that only runs on this Mac, and votes with it. Needs [Foundry](https://getfoundry.sh), and `MINTPASS` names a checkout of [mintpass](https://github.com/bitsocialnet/mintpass) where `yarn hardhat compile` has run |
| `corepack yarn catalogue:gutenberg` | Makes the Project Gutenberg collection that the app suggests |
| `corepack yarn catalogue:highlights` | Makes the small collection with every kind of file |
| `corepack yarn catalogue:import` | Builds `catalogue/4` lists or sharded collections from Gutenberg, OPDS, OpenAlex, arXiv, or DOAB |
| `corepack yarn directories:export` | Exports optional static BSIP-19 Format 1 files and the BSIP-18 `CPASS` criteria manifest |
| `corepack yarn indexer` | Makes, checks, copies, continues and posts a collection |
| `corepack yarn icons` | Draws the web app’s icons again from `public/mark.svg` |
| `corepack yarn type-check`, `lint`, `format`, `knip` | Checks and formats the code |

The [desktop guide](desktop/README.md#rebuild-and-verify) lists the full tests, which start private nodes and drive the built app.

## Research

**Why build it**

- [Anna’s Blog (2022–2026), the December 2026 shutdown, and architectural lessons](research/annas-blog-and-lessons.md)
- [What disappeared with Anna’s Archive and what survived](research/annas-archive.md)
- [Other projects, including The Last Shelf, Many Copies and Swarmholler](research/competition.md)
- [What a successful Bitsocial would change](research/ecosystem.md)

**What the experiments found**

- [Discussion that outlives its communities](research/cross-app.md)
- [Recovery across Bitsocial, BitTorrent, IPFS and existing readers](research/handoff.md)
- [What Soulseek, eMule, RetroShare and Direct Connect teach us](research/file-sharing-apps.md)
- [Offline search, signed corrections and rollback, measured](research/experiment.md)

**What comes next**

- [Roadmap: what the first public version contains](roadmap.md)
- [Proposals: posting from the web, email sign-up and the pass](research/proposals.md)
- [Architecture, failure cases and rights decisions](research/design.md)
- [The Bitsocial client design](research/client.md) and [a 20-question test with readers](research/field-study.md)
- [The name, `peoplesarchive.bso` and distribution](research/name-and-distribution.md)
- [Community mirrors on the Bitsocial projects page](research/mirrors.md)

## Ecosystem

| Project | Role |
| --- | --- |
| [Bitsocial](https://bitsocial.net) | The protocol for communities, posts and identities |
| [ModelSwarm](https://github.com/bitsocialnet/modelswarm) | Hugging Face alternative. This project includes copies of its signature checks and BitTorrent code |
| [Seedit](https://github.com/bitsocialnet/seedit) and [5chan](https://github.com/bitsocialnet/5chan) | Apps whose posts can cite a file |
| [Bitsocial Indexer](https://github.com/bitsocialnet/bitsocial-indexer) | Search across Bitsocial communities |
| [Infinipedia](https://github.com/bitsocialnet/infinipedia) | Encyclopedia whose articles could cite the same editions |

## License

[GPL-3.0-or-later](LICENSE) for the code. [Archivo](src/fonts/Archivo-OFL.txt) is under the SIL Open Font License. The app has a smaller version of it. The files keep their own terms.
