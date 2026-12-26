# People’s Archive

**Find the right edition, check its source and recover it from other readers.**

[Mac desktop app and test guide](desktop/README.md) · [Shutdown test](desktop/example/acceptance.txt) · [Desktop screenshot](desktop/example/browse.png)

The local Mac build can discover independently signed catalogues through Bitsocial, search on this device and download a complete book over BitTorrent. Open the app and choose **Start private trial**. Search for `Frankenstein 1831` after the original publisher stops. **Read book** works offline. **Seed book** is a separate choice.

The controlled test went further. A second cold desktop recovered that same edition after all three publishers and their torrent seeds were removed. The Bitsocial directory, private DHT routers, two explicitly pinned IPFS catalogues and a reader who opted into seeding remained. All processes ran on one physical Mac.

## Separate discussion experiment

[Open the offline demonstration](cross-app/index.html) · [Why Bitsocial changes the decision](research/ecosystem.md) · [What actually worked](research/cross-app.md)

In the demonstration, a 5chan reply in an 1818 *Frankenstein* thread points to the 1831 printing. A Seedit contributor in another community cites that same edition. Switch from **First reading** to **After shutdown** to see a conflicting answer posted after the first library reader was gone. Choose **New group** to see how another community picked up the correction, checked the book and added evidence after both original groups had disappeared.

This is a research repository for `peoplesarchive.bso`. There is no public service, deployment or affiliation with Anna’s Archive. The experiments used one physical Mac, disposable identities, scripted choices, private peers and separately retained public-domain texts. No books are tracked here. A reader needs a surviving copy and a way to find it.

## What survives?

**Discussion.** In five complete trials, scripts posted four messages through ordinary Seedit and 5chan forms. Neither app needed a People’s Archive installation. A fresh Bitsocial Forum session read the discussions. A separately operated Indexer process saved the four records before the community hosts went away. An independent importer attached those records to the correct books in Zhicang. [Trial log](cross-app/example/session.txt) · [Reproduction guide](cross-app/README.md)

**An independent continuation.** A small pkc-js script shared the signed 5chan reply in a new community. A fresh Seedit session saw the original link and responded with line numbers and a file digest. The new group’s Indexer kept the reply inside the crosspost, yet searches for the Gutenberg ID returned zero results. An [eight-file replay](cross-app/README.md#recover-from-the-last-group-alone) recovered the exact edition from the new group and the approved catalogue alone. [Third group log](cross-app/example/relay.txt)

**Catalogue and files.** A separate experiment tested custody and succession.

In three local trials, a Mac and a fresh Linux virtual machine recovered a catalogue from a surviving peer. The original publishers and their Bitsocial communities were gone. A new curator added the 1831 *Frankenstein* alongside the 1818 edition under a new key. Readers could refuse that update, keep searching, then accept it and open both texts.

[Results and limitations](research/handoff.md) · [Trial transcript](handoff/example/session.txt) · [Reproduction guide](handoff/README.md)

## Try it locally

Open [cross-app/index.html](cross-app/index.html) directly in a browser. The file is self-contained. To check the saved discussion and catalogue together on the original Mac, run `local/lab-env/bin/python -IB cross-app/verify.py`. A [clean export](cross-app/README.md#check-a-copy-of-this-repository-alone) needs only Python with three packages and the Kubo CLI.

To repeat the check through ModelSwarm and compare the two separately stored texts, run these from the repository root. See the [experiment guide](cross-app/README.md) for the required sibling sources.

```sh
node --test cross-app/reader.test.mjs
node cross-app/reader.mjs
node cross-app/snapshot.mjs --books local/readers-sources
```

**Replay the handoff.** On the original Mac run the following from the repository root. The first command checks the preserved signatures and reader choice offline. The second runs the same editorial handoff with ordinary signed Git bundles, using temporary keys. See the [guide](handoff/README.md) for a clean checkout.

```sh
local/lab-env/bin/python -B handoff/check_example.py --books local/readers-sources
python3 -IB handoff/git_control.py
```

**Try the separate search study.** Open [study/index.html](study/index.html) in a browser. On the original Mac, `local/peoples-archive.html` includes 79,823 Gutenberg records plus three Wikisource references. Compare the two editions, save one and make a note. Filter by Wikisource for an 1823 lead. This offline UI has its own sample data. It does not import the signed history.

## What remains to prove?

**Connect the small reader to shared citations.** Assuming successful Bitsocial apps and a working chain, the strongest reason is that a contribution in one app can improve a source page in another. Zhicang can share in that advantage. The desktop and citation experiments are still separate. A full standalone service still needs evidence of independent adoption, better decisions and lasting custody.

The [client design](research/client.md) targets the draft BSIP-23 requirements. This replay is an experiment. The [20-question comparison](research/field-study.md) sets out how to test the benefit against existing readers and ordinary source pages. No human study has run.

## Research

- [What disappeared, what survived and how Anna’s Archive looked](research/annas-archive.md)
- [The Last Shelf, Many Copies, Alexandria, Swarmholler and other projects](research/competition.md)
- [What Zhicang can already do after the founder disappears](research/zhicang.md)
- [Which parts of recovery worked across Bitsocial, BitTorrent, IPFS and existing readers](research/handoff.md)
- [Measured offline search, signed corrections and SQLite rollback](research/experiment.md)
- [Proposed architecture, failure cases and rights decisions](research/design.md)
- [Name, .bso registration and desktop distribution](research/name-and-distribution.md)
- [A separate proposal for community mirrors on the Bitsocial Projects page](research/mirrors.md)
