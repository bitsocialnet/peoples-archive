# Who can already keep a library running?

Assessment on December 26, 2026. **Use existing clients first.** A new search app would duplicate working software. The question is whether ordinary participants can restore a collection, choose a new curator and receive a new edition in another client without asking the original operator for anything. Treat the absence of a demonstrated procedure as an open question, never as proof of impossibility.

**Follow-up on the same day.** We exercised [Zhicang’s native controls](zhicang.md), signed Git bundles, Swarmholler, Vellum and two OpenBookSearch adapters. The [handoff report](handoff.md) separates their measured results from the document and website review below. It also explains why the trial supports a small integration for now.

## Why this matters

[Anna’s team](https://annas-archive.gl/) reported losing access to its servers and said third parties had backed up much of the data. A backup can persist while the service, ability to acquire new titles and means to check a citation all disappear. See the [interface and shutdown study](annas-archive.md).

A [recovery study](https://github.com/gua1/shadow-library-recoverability-study) reported 20,469 of 25,386 active torrent descriptors verified in its third snapshot. Three collections accounted for most of the gaps. A descriptor contains filenames and piece hashes. The study also reported a successful restore of the first descriptor snapshot on another machine. Neither number measures books a reader could open.

Keep four measurements separate for every collection. How many records can someone search? How many exact files can they open? How many independent participants can repair a loss? Who can publish the next accepted revision?

## Closest projects

| Project | Evidence | Consequence for People’s Archive |
|---|---|---|
| [The Last Shelf](https://thelastshelf.org/) | Claims 157 million records. Its [desktop releases](https://git.thelastshelf.org/thelastshelf/lastshelf/releases) included 1.4.8 on December 25. The public search returned 6,629 results for *Frankenstein*, showing up to 800. One Shelley record was explicitly absent from known torrents. Its FAQ describes configurable mirrors, remote queries, private operation of the catalogue and a future catalogue torrent. | A much more complete reading experience than our study. Test independent catalogue restoration again when the distribution plan ships. |
| [Swarmholler](https://github.com/emberian/swarmholler/tree/a0fd31ef9ee5357df8ebf9f240651c63983aa87c) | Local SQLite/FTS5 search, optional remote queries, source-aware file matching, selective BitTorrent and DOI lookups via OpenAlex. Its 11.86 million records in 1.71 GiB came from an August 2022 Z-Library snapshot plus Gutenberg. Its guide budgets about 7 GiB for that build. The larger book and journal input alone is about 260 GB compressed across 24 shards. | Reuse the search engine. A small starter import is not a full Anna restoration. Its [federation](https://github.com/emberian/swarmholler/blob/a0fd31ef9ee5357df8ebf9f240651c63983aa87c/federation.py#L1-L54) searches installed catalogues. It does not choose who may continue their history. |
| [Many Copies](https://manycopies.org/) | Publicly searchable, with an 1818 *Frankenstein* entry observed. Its [swarm dashboard](https://swarm.manycopies.org/) showed one complete copy and 26 partial copies of the 22 GB catalogue at the December 26 11:11 UTC snapshot. It displayed 1.61 TB stored of a separate 96.8 TB server queue. | Strong precedent for a catalogue people can seed. A single observation can miss cold copies, and partial peers may collectively contain every piece. Record a successful fresh restore before making availability claims. |
| [OpenBookSearch](https://github.com/zhuangbiaowei/open-book-search/tree/cc86d00ba4cb9cc593287b2ea86d023c0f99c6f3) | Twelve adapters, including Many Copies and a [local Swarmholler adapter](https://github.com/zhuangbiaowei/open-book-search/blob/cc86d00ba4cb9cc593287b2ea86d023c0f99c6f3/packages/adapters/obs_adapters/swarmholler.py#L265-L300). Groups works, editions, sources and access points. The adapter skips negative Gutenberg source IDs to avoid duplicates. | Direct overlap with the original user experience proposal. Better edition matching alone is a weak reason to start another project. |
| [Zhicang 1.4.1](https://github.com/txmu/zhicang/tree/b0c671e5a7005cedfce1f3c7ffb97501bc52368c) | An independent SaveAnna chain, signed catalogues, governance, local reader, OPDS, signed discussions and erasure repair. Its seed records describe an observed inventory. Its [FTS module](https://github.com/txmu/zhicang/blob/b0c671e5a7005cedfce1f3c7ffb97501bc52368c/swarmholler.py#L29-L107) indexes swarm names and health fields. The similarly named Swarmholler CLI uses a different bibliographic database. | Strongest challenge to the original idea. Test planned succession separately from a new curator whom the founder never appointed. |
| [Nexus / STC](https://github.com/nexus-stc/stc/tree/f65119dfba529bb989e8d23fb2dcb423c0d7ecf1) | Describes Summa searching partial IPFS indexes in a browser using WASM, a server and Python tooling. Public site retrieval failed from the network checked. | Take selective search seriously. A failed request and older public code do not establish that the service ended. |
| [Vellum](https://github.com/francofgp/vellum/tree/616449d2752966fdce7422b08853a46975cd658a) | Native offline search and verification with user-supplied CSV, JSONL or Parquet datasets. | Another reason to avoid a desktop wrapper as the main innovation. |
| [ArcaNet](https://github.com/AncientTree/ArcaNet/tree/32f04f8d323ff153178a2cc34db781865bc4f593) | Alpha desktop storage and credit system. Its roadmap explicitly delegates global bibliographic search to external tools such as Swarmholler. | Independent developers already separate search from delivery. |

The browser checks above involved queries and public status pages only. Project totals are reports by their operators. No membership, download success rate, legal status, network size or worldwide uptime was inferred from them.

## Alexandria is already occupied

[Alexandria.io](https://alexandria.io/) traces its work to 2014. [September draft 0.6](https://alexandria.io/documents/dloa-draft-v06) describes a shared record graph, Bitcoin publication ordering, index nodes, competing applications, distributed storage including BitTorrent and IPFS, HYPATIA and token incentives. The site labels its new screens as interface studies. [OIP Lite](https://github.com/DevonJames/oip-lite/tree/7f4f90e86afa1520ab881b918d8354a9c0415ed6) documents working components for Arweave indexing, GUN node sync, WebTorrent distribution and Elasticsearch. The draft and that earlier implementation have different responsibilities. A persistent proof of publication cannot by itself restore the media.

This is strong prior art for the longer-term universal library idea. We found neither evidence of an Anna-scale recovery in this stack nor grounds to declare the project dead. The name also overlaps with [Alexandria.cc](https://app.alexandria.cc/), [Alexandria Books](https://www.alexandriabooks.com/) and library management software. See the [naming decision](name-and-distribution.md).

## Adjacent work worth reusing

* [ATor](https://github.com/Project-ELYX/ATor) prioritizes endangered swarms. [Freedom Index](https://freedomindex.dogpat.ch/) measures observed pieces. A 24-hour view showed 17.28% with at least three observed copies. A popular file cannot compensate for a missing piece of another file.
* [LOCKSS](https://www.lockss.org/gln) gives libraries actual custody and audits and repairs copies across institutions. This is the operating model to learn from. [IPFS persistence](https://docs.ipfs.tech/concepts/persistence/) requires participants to retain data. Anna’s [historic IPFS experiment](https://archive.hillow.org/websites/annas-archive.li/blog/putting-5,998,794-books-on-ipfs.html) was later marked deprecated.
* [After Anna](https://github.com/zeyuShawn/after-anna) monitors alternate sources. [Lea’s Archive](https://github.com/thekester/leas-archive) inherits the application and offers a small OpenStax demonstration with Open Library queries. [Open Library dumps](https://openlibrary.org/data) and [Gutenberg catalogues](https://www.gutenberg.org/ebooks/offline_catalogs.html) are potential inputs for further experiments.
* [Swarmholler GUI](https://github.com/troturier/swarmholler-gui) and [Shelfmark](https://github.com/calibrain/shelfmark) address the interface and request workflow. [Kiwix](https://kiwix.org/en/) distributes offline collections. Existing source libraries can disappear individually, so a browser that only queries them live is insufficient.
* [BookWyrm](https://joinbookwyrm.com/) already supports federated reading and reviews. [OpenLibrarian](https://github.com/RydalWater/OpenLibrarian) explores social reading on Nostr. For Bitsocial, prioritize signed decisions about exact editions that other curators can reuse.

## Decision rule

The subsequent [Bitsocial review](ecosystem.md) adds social reading alternatives and the [Zhicang importer](cross-app.md#could-zhicang-do-the-same-thing) tests whether a rival reader can reuse the same corrections.

Before an installer, new chain, hosted index or more domain purchases, test the following with redistributable works.

1. Make a catalogue usable in an existing client.
2. Let two independently keyed curators issue updates. Record exactly what the reader trusts ahead of time.
3. Give another participant a complete, verifiable copy of the metadata and an independent path to the works.
4. Remove the founder's infrastructure, local storage and signing ability.
5. On a clean reader recover the collection, search it and open a previously uncached work. Repeat with missing content and report the difference.
6. Have a new curator continue the history without the founder. Verify a fresh edition in independently developed software. A user must be able to decline that branch.

If an existing stack already meets those requirements, document that path and use it. If an adapter suffices, keep it small. Even a successful local demonstration needs an independent maintainer willing to repeat it before it justifies another product.
