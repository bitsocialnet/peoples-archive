<h1 align="center">
  <a href="#try-it-on-a-mac">
    <picture>
      <source media="(prefers-reduced-motion: no-preference)" srcset="docs/readme/peoples-archive.svg#open">
      <img src="docs/readme/peoples-archive.svg" alt="People’s Archive" width="100%">
    </picture>
  </a>
</h1>

<p align="center"><em>A library kept by its readers. No owner, no central server, nothing to donate to.</em></p>

<p align="center">
  <strong><a href="#try-it-on-a-mac">Try it on a Mac</a></strong> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#what-has-been-tested">What has been tested</a> ·
  <a href="#what-is-missing">What is missing</a> ·
  <a href="#research">Research</a>
</p>

**What happens to the books when a library disappears?** Start the trial in the app and it happens in front of you. First Editions publishes a catalogue, shares *Frankenstein* and shuts down for good. Its name stays in the list. So does the book, because another library kept a copy. Find it, check it against its signed record and read it offline.

[![People’s Archive showing three covers. The 1818 Frankenstein is selected, with two indexers listing it, its file size, a BitTorrent download button and the first reader’s message.](docs/readme/covers.webp)](#try-it-on-a-mac)

People’s Archive is a desktop app for finding, checking and keeping books. Independent indexers publish the catalogues. Search runs on your own computer. The files come over BitTorrent from anyone who still has them. Readers talk about the books in ordinary [Bitsocial](https://bitsocial.net) communities.

**Early preview.** The Mac app works, on a private network it starts for itself on one computer. There is no public archive, installer or web app yet.

## When an Indexer Goes Offline

An indexer is anyone who publishes a catalogue. Each one signs its own list and announces it in a Bitsocial community, so no single indexer is the archive.

![The Indexers page. First Editions is drawn as an empty outline and marked Unavailable. Northstar Library and Riverbank Books are available with two editions each.](docs/readme/indexers.webp)

Here First Editions is gone. Its signed announcement is still on Bitsocial, but nobody has its catalogue. Between them, the other two still list all three books. Anyone can announce another catalogue under a new key, within the community’s rules.

Your last verified copy of each catalogue stays searchable offline. **Seed book** shares a book you have downloaded, for up to 24 hours, so the next reader can get it from you.

## What Readers Say

**Is this the right *Frankenstein*?** Mary Shelley published it in 1818 and revised it in 1831. Many listings do not say which text you are getting. A reader who knows can answer once, and the answer stays with the edition.

![The Conversation layout in the dark Pine theme. One reader asks which text this is and says it is the 1818 one. Another replies that the 1831 text is the revision, with a link to that edition.](docs/readme/conversation.webp)

A post that links to an exact edition appears beside that book, even if the thread began under another one. The posts are normal Bitsocial posts, so nobody needs this app to write one. In a [separate experiment](cross-app/README.md), corrections written in Seedit and 5chan reached the right edition this way.

Every message is signed. The app checks the signature and shows part of the author’s key next to the name they chose.

## Make It Yours

Open **Settings** (**⌘,**) to choose how you browse. Changes show at once.

| List with filters, top bar, Lapis | Shelves, sidebar, Bronze |
| :---: | :---: |
| ![Search results with filters for messages, indexer and author](docs/readme/list.webp) | ![One large book above a shelf for each indexer](docs/readme/shelves.webp) |
| **Table, top bar, Slate** | **A theme of your own** |
| ![A table of editions with the chosen book’s details below](docs/readme/table.webp) | ![The theme editor with a name and five colours](docs/readme/theme.webp) |

- **Five layouts:** Covers and details, Conversation, List with filters, Table and Shelves.
- **Three navigation styles:** a narrow sidebar, a wide sidebar or a top bar.
- **Eight themes,** each light and dark: Oxblood, Lapis, Ink, Pine, Stone, Slate, Bronze and Porphyry.
- **Your own themes.** Pick five colours. If text would be hard to read, the app strengthens it.

## Try It on a Mac

You need Apple silicon and macOS 15 or newer. There is no installer, so the app is built from this checkout. Prepare the [listed dependencies](desktop/README.md#rebuild-and-verify) first, then run this from the repository root.

```sh
node desktop/build.mjs
open 'local/desktop/People’s Archive-darwin-arm64/People’s Archive.app'
```

1. Choose **Start private trial**. Three indexers start on your Mac, and the first one shuts down.
2. Open **Indexers** to see which ones are left.
3. In **Browse**, search for `Frankenstein 1831`. **File details** shows the publisher’s key, the signed post, the catalogue and the expected file hash.
4. Choose **Download with BitTorrent**, then **Read book**.
5. Quit, disconnect from the internet and open the app again. Your book is under **On this Mac**.

The trial uses temporary keys and three public-domain texts from Project Gutenberg. Nothing leaves your Mac. The [desktop guide](desktop/README.md) covers every step, and how to connect your own Bitsocial node.

## How It Works

| | One website | People’s Archive |
| --- | --- | --- |
| Catalogue | A database on the operator’s servers | Signed catalogues from independent indexers, fetched over IPFS |
| Search | Runs on the website | Runs on your computer |
| Files | The operator’s servers and mirrors | BitTorrent peers who keep a copy |
| Discussion | Accounts and comments on that site | Bitsocial communities, shared with apps such as Seedit and 5chan |
| Trust | You trust the domain | You check signatures and file hashes |
| Running costs | Servers paid for by donations or memberships | No central server. Indexers and communities run their own nodes |
| If the operator disappears | Search stops, and someone has to rebuild it from backups | Other indexers stay listed, and anyone can publish the next catalogue |

The app checks every download against the size and SHA-256 in the signed catalogue, and checks the file again each time you open it. A signature proves who published a record. It cannot prove the record is right, so the app always shows which indexer it came from.

A file still needs someone to keep it. If nobody has a copy, the catalogue can say exactly which book is missing but cannot bring it back.

## What Has Been Tested

| Experiment | What was taken away | What still worked |
| --- | --- | --- |
| **[Desktop app](desktop/README.md#what-survived)** | All three publishers and every original seed | A second copy of the app, starting empty, found the signed catalogue and downloaded the 1831 *Frankenstein* from the first reader. [Recorded run](desktop/example/acceptance.txt) |
| **[Discussion across apps](research/cross-app.md)** | Both original communities | Posts from Seedit and 5chan were still matched to the right editions, by this project’s reader and inside [Zhicang](research/zhicang.md), an independent library app. [Recorded run](cross-app/example/session.txt) |
| **[New curator](research/handoff.md)** | The original publishers and their communities | A Mac and a fresh Linux virtual machine recovered the catalogue from a surviving peer. A new curator added the 1831 edition, and readers could accept or refuse it. [Recorded run](handoff/example/session.txt) |

Every test ran on one physical Mac with temporary identities. In the desktop test the directory community, private DHT routers and two pinned catalogues stayed up. The tests show that recovery works, not that anyone outside this project is keeping copies yet.

You can replay two of them in a browser without installing anything. Download [cross-app/index.html](cross-app/index.html) to follow the discussion before and after the shutdown, or [study/index.html](study/index.html) to compare editions in an earlier search study.

## What Is Missing

- **A public archive.** Someone has to run the first public directory and indexers. The trial network is private.
- **Writing from the app.** It reads messages but cannot post yet. Use another Bitsocial app to write one.
- **Restarting an indexer in one click.** Anyone may take over, but today that means running a node and the [publishing script](desktop/lab/publish.mjs).
- **Scale.** The app reads plain-text Gutenberg editions of up to 16 MiB and catalogues of up to 256 books. It has not been tried with millions of records.
- **Other platforms.** A web app, Windows and Linux are not built.
- **Independent people.** No one outside the project has run an indexer, and [no study with readers](research/field-study.md) has taken place.

## FAQ

### Is this Anna’s Archive?

No. [Anna’s Archive went offline on December 16, 2026](research/annas-archive.md), and this project has no connection to its team, files or servers. It starts from the same question: how can a library outlive the people who run it?

### Is it legal?

People’s Archive is software, like a BitTorrent client. Whether you may share a book depends on the book and on where you live. This repository contains no books, and its tests use public-domain texts. Each indexer chooses what to list, and each community moderates its own posts.

### Do I need an account, a wallet or a token?

No. Searching, downloading and reading need none of them.

### Can it be taken down?

A host can go offline, a community can remove a post and an indexer can stop. The others carry on. The app and the catalogues you already have keep working offline. New downloads need at least one person who still shares the book.

### Can other people see what I read?

Search stays on your computer. Downloading or seeding over BitTorrent shows your IP address to other peers, as in any BitTorrent client. In the trial, those peers are all on your own Mac.

## Development

| Folder | What is in it |
| --- | --- |
| [desktop](desktop/README.md) | The Mac app: interface, Bitsocial discovery, BitTorrent worker, private trial and tests |
| [cross-app](cross-app/README.md) | The discussion experiment with Seedit, 5chan, Forum and the Bitsocial Indexer |
| [handoff](handoff/README.md) | The signed catalogue and the change of curator |
| [study](study/index.html) | The earlier offline search study |
| [research](#research) | Findings, comparisons and design notes |

The app is plain HTML, CSS and JavaScript in a sandboxed Electron window, with a Python and libtorrent worker for transfers. These tests need no network.

```sh
node --test desktop/tests/catalogue.test.mjs desktop/tests/talk.test.mjs
node --test cross-app/reader.test.mjs
```

The [desktop guide](desktop/README.md#rebuild-and-verify) lists the pinned dependencies and the full tests, which start private nodes and drive the built app.

## Research

**Why build it**

- [What disappeared with Anna’s Archive and what survived](research/annas-archive.md)
- [Other projects, including The Last Shelf, Many Copies and Swarmholler](research/competition.md)
- [What a successful Bitsocial would change](research/ecosystem.md)

**What the experiments found**

- [Discussion that outlives its communities](research/cross-app.md)
- [Recovery across Bitsocial, BitTorrent, IPFS and existing readers](research/handoff.md)
- [What Zhicang can already do after its founder disappears](research/zhicang.md)
- [Offline search, signed corrections and rollback, measured](research/experiment.md)

**What comes next**

- [Roadmap: what the first public version contains](roadmap.md)
- [Architecture, failure cases and rights decisions](research/design.md)
- [The Bitsocial client design](research/client.md) and [a 20-question test with readers](research/field-study.md)
- [The name, `peoplesarchive.bso` and distribution](research/name-and-distribution.md)
- [Community mirrors on the Bitsocial projects page](research/mirrors.md)

## Ecosystem

| Project | Role |
| --- | --- |
| [Bitsocial](https://bitsocial.net) | The protocol for communities, posts and identities |
| [ModelSwarm](https://github.com/bitsocialnet/modelswarm) | Hugging Face alternative. The app uses its signature checks and BitTorrent code |
| [Seedit](https://github.com/bitsocialnet/seedit) and [5chan](https://github.com/bitsocialnet/5chan) | Apps whose posts can cite a book |
| [Bitsocial Indexer](https://github.com/bitsocialnet/bitsocial-indexer) | Search across Bitsocial communities |
| [Infinipedia](https://github.com/bitsocialnet/infinipedia) | Encyclopedia whose articles could cite the same editions |

## License

[GPL-3.0-or-later](LICENSE) for the code. [Newsreader](desktop/ui/fonts/Newsreader-OFL.txt) and [Instrument Sans](desktop/ui/fonts/InstrumentSans-OFL.txt) are under the SIL Open Font License. Books keep their own terms.
