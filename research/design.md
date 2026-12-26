# A library browser that survives its publisher

**The unit worth preserving is a useful answer to a reader's question.** A student wants the 1818 *Frankenstein* for a seminar. A search yields dozens of near-identical titles. Which is the original edition? Which is a French translation? Is there a scan with the pagination their professor cited? Can they keep that answer when a website disappears?

Start there. Search must be useful with zero other users. A good correction from one person should improve that answer in several libraries.

## Who does what

| Participant | Provides | Has no authority over |
|---|---|---|
| Source library | Its own records, evidence and terms of access | Other libraries' assertions |
| Indexer | A selection of metadata, transformations, release history and signing key. May optionally answer remote queries. | What else the reader follows, or the authorship of the underlying works |
| Mirror | Identical catalogue bytes, with no signing key required | Changing a catalogue under its old digest |
| Bitsocial community | Its moderation, discussions, reading lists and recommended corrections | The reader's private shelves or another curator's edition mapping |
| Desktop reader | Local index, preferences, private notes, subscriptions, accepted evidence and verification | Guaranteeing that a provider will serve a work tomorrow |

The project can release the client and format without operating an index, proxy, identity provider, tracker or book server. Someone still needs to produce the first useful indexes. For the pilot, provide a reproducible importer that runs on a reader's device and starter metadata with documented reuse terms. Seek a library or reading group willing to publish a second, independently maintained collection. Two relays of the same team's catalogue test delivery, not independence.

## The reader experience

1. **Find.** Launch straight into local search. No wallet, account, node, source setup or network wait. Accept an identifier, author, title or translator. Surface which collections are installed, their dates and whether coverage is partial. A miss means “no match in the collections searched.” A deliberate “Ask another catalogue” action names the recipient before sending the query.
2. **Compare.** Group well-supported editions of the same work. Keep language, translator, year, format, volume and source visible in the list. Let readers expand raw records, compare conflicting claims, exclude bad sources and turn off a curator's grouping. Keep the high-density table for researchers. Start with books. Add journal articles only once the edition model handles versions and corrections.
3. **Choose access.** Independent actions for provider page, library lending, open reading and metadata only. Show access terms and when evidence was checked. Mark an old observation as old. Never transform a working catalogue page into an “available book” claim.
4. **Keep.** Save a durable citation plus the selected edition and source record to a local shelf. Export a small reading list with identifiers, exact catalogue revisions, attribution, citations and optional notes. Another reader should be able to inspect it offline. Omit private annotations by default.
5. **Contribute deliberately.** A reader can turn a discrepancy into a signed, sourced correction. Their private notes and shelves never become public just because they signed in. Show the audience, identity and the precise public text before publication. Reading works without social traffic.

**The best social feature is a correction that follows the edition.** Imagine a professor publishing a syllabus. Someone points out that the link labelled 1818 leads to the 1831 revision, with both title pages as evidence. Another catalogue has a different URL for the correct edition. The entire group can benefit from that one correction without changing everyone's saved notes or forcing the two libraries to consolidate.

## Data flow

```text
library exports, OPDS, institutional feeds
                 │
  independent indexers A, B … ─────► signed descriptions on Bitsocial
                 │                              │
     immutable metadata snapshots      reader-selected communities
                 │                      corrections and reading lists
                 ▼                              ▼
   file import, HTTPS or IPFS ───► verify locally ───► local index
                                                          │
                                                  search and compare
                                                          │ explicit click
                                                   provider or library
```

A directory of remote search boxes collapses when those boxes stop answering. Make the *data* portable and regenerable. Use ordinary [OPDS](https://specs.opds.io/opds-2.0) where it fits for existing catalogue and acquisition semantics. Add a signed envelope around snapshot delivery. Avoid a new book-description standard or a new blockchain.

### Identity before deduplication

| Object | Stable reference or evidence | Appropriate contribution |
|---|---|---|
| Work | Namespaced work ID and curated aliases | Themes, book clubs and recommendations |
| Edition or translation | A namespaced edition ID, backed by publication, translator, language, volume and source evidence | Corrections, translation comparisons and syllabus choices |
| Source record | Source namespace plus native ID, qualified by snapshot for reproducibility | “This record has the wrong year” |
| Particular file | Strong digest and byte size where independently available | “Pages 90–96 are missing from this scan” |
| Access offer | Provider, resource ID, access type, terms and observation date | “This lending link moved” |
| Conversation | Community address and thread CID, plus typed subject references within the signed text | Community-specific moderation and replies |

Never conflate an ISBN with a byte hash, a DOI with unrestricted access, a shared title with the same edition, or an old file identifier with a trusted signature. Treat matches as versioned claims. Show who grouped which records and why. Leave uncertain matches apart. A later split preserves private notes on the original cited records and asks before moving ambiguous edition notes. A curator can sign a correction layer without republishing the whole base database. Multiple communities can host different discussions about the same subject.

### What gets signed

A short PKC post by a curator commits to the digest of a bounded manifest. The manifest identifies the collection within that curator's key, schema, sequence, previous manifest digest, creation date, coverage, upstream provenance, transformation version, rights basis and a list of parts. Each part describes deterministically encoded data, byte count, record count, size limits and digest. Optional locators can change without changing identity. Readers obtain the first expected curator key independently, or knowingly accept a new one. A key proves the origin of a claim. It cannot certify completeness, legality, quality or truth.

* Start with complete, independently replaceable collections by language, institution or topic. Publish plain, bounded data. Build SQLite FTS5 locally. Never execute an indexer's code, plugins or SQL. Use fixed adapters. Cap rows, decompressed size and parse time. Treat an unknown schema as unsupported.
* Validate the signature, expected key, collection and digest before importing. Check each part and count. Build a new generation separately. After a successful test query, atomically switch the local pointer. A power loss, partial download, concurrent older update or full disk must leave the previous generation usable. Serialize the final switch per collection and recheck sequence there. Keep private data in a separate store.
* A lower sequence is historical. Two digests at the same sequence are a conflict. Preserve the last accepted copy and show the discrepancy. Require signed continuity for key changes or an explicit new trust choice. A fresh install needs an independent recent checkpoint to detect a withheld newer version.
* Add deltas only after measuring full refresh costs. Include the exact parent digest, tombstones and an occasional complete snapshot so a lost incremental update does not strand a new user. Visible dates beat an unsupported “latest” label.
* A third party can mirror the exact bytes without permission to speak for the original publisher, subject to redistribution rights. A fork that chooses different records announces itself under its own key. Maintain a small portable export of acceptable manifests, public keys and selected data for first use without any website.

### Concrete reuse in this workspace

Sources below are pinned to the local checkouts inspected on December 26. The application behavior described above is proposed.

| Existing implementation | Reuse and boundary |
|---|---|
| [ModelSwarm, publisher record and manifest binding](https://github.com/bitsocialnet/modelswarm/blob/14c2a9ab158292318d0204e8e4c5e7dc198e6273/src/lib/verify-bundle.ts#L105-L144) | Use the small signed record and separate data pattern. Its bundle parser expects model-specific fields. Do not bend that schema into a book release. |
| [ModelSwarm, immutable record checks](https://github.com/bitsocialnet/modelswarm/blob/14c2a9ab158292318d0204e8e4c5e7dc198e6273/src/lib/discussion-client-protocol.ts#L186-L241) and [report matching](https://github.com/bitsocialnet/modelswarm/blob/14c2a9ab158292318d0204e8e4c5e7dc198e6273/src/lib/run-report.ts#L181-L201) | Check the publisher and exact original, the crosspost in a particular hub, and the reply's parent separately. Bind a correction to a specific record or edition. A missing-page report requires an actual file identity. See the [local test](experiment.md). |
| [ModelSwarm reply reading](https://github.com/bitsocialnet/modelswarm/blob/14c2a9ab158292318d0204e8e4c5e7dc198e6273/src/lib/discussion-snapshot.ts#L27-L97) | Keep verified results on a partial fetch. Bound the scan and report missing evidence. Leave hub checks opt-in because reading habits can be sensitive. |
| [pkc-js 0.0.198](https://github.com/pkcprotocol/pkc-js/blob/49a96e5451b3724440177305a37ae8067a26d1f9/src/pkc/pkc.ts#L842) and [crossposts, draft BSIP-12](https://github.com/bitsocialnet/BSIPs/blob/4992876d6f8176e996a3c56085b389880c0d0561/BSIPS/bsip-12.md) | Use existing signers, comments, pages, challenges, crossposts and replies for announcements and human activity. A locally valid embedded record proves authorship. Community acceptance and moderation require separate current evidence. |
| [bitsocial-indexer import](https://github.com/bitsocialnet/bitsocial-indexer/blob/011d31985fab6cd66ac552545c248686b6800317/server/src/import-snapshot.ts#L8-L26) and [snapshot contract](https://github.com/bitsocialnet/bitsocial-indexer/blob/011d31985fab6cd66ac552545c248686b6800317/README.md#snapshots) | Existing SQLite search, bounded downloads, count checks and transactional import are useful precedents. It imports communities and comments into an empty database. It cannot merge book catalogues as shipped. Use it for public discussion discovery if needed. |
| [Draft BSIP-23](https://github.com/bitsocialnet/BSIPs/blob/4992876d6f8176e996a3c56085b389880c0d0561/BSIPS/bsip-23.md) | Build toward opening compatible communities by address, publishing wherever supported, portable keys and replaceable nodes. An optional Forge RPC is one way in. A read-only local HTML experiment is not a full Bitsocial client. |

Do not import ModelSwarm's weight transfer and automatic seeding behavior for books. If there is a distribution bottleneck, measure it first on openly redistributable **catalogues**. A public peer network can reveal IP addresses and the collections a person selects. Never contact peers by default merely to populate the results screen.

## What survives a failure?

| Remove | Existing reader | Fresh install |
|---|---|---|
| Project site, DNS, registry gateway, GitHub | Installed reader, search, shelves and cached evidence work | Needs a retained installer and a trusted way to authenticate it |
| One metadata host | Last good snapshot works, another mirror can supply identical parts | Needs at least one source for every chosen part, or a portable copy |
| Original indexer and its signing key | Old verified copy works. Follow another publisher for new revisions. | Can import old signed data. Cannot claim anyone is the old publisher. |
| Bitsocial hub, Forge or all RPC providers | Local search and private shelves work. Social state is stale. | Can read a local package. Live community access waits for a node and reachable records. |
| Every provider of one edition | Citation, reviews and local metadata remain | No browser can recreate the absent work from its catalogue entry. |
| Reader's disk | Only exported data or independent backups survive | Private notes require the reader's own backup. |

A network of mirrors behind one storage account, key or gateway still has a shared failure mode. Test independence by restore drills. Count successful restores by independent operators, not URLs.

## Rights, privacy and defaults

A browser can have a smaller operational footprint than a hosted library. That does not settle legal responsibility. In the EU, the [Court of Justice in C-610/15](https://curia.europa.eu/jcms/jcms/p1_370399/en/) considered the deliberate organization, indexing and facilitation of access to unauthorized works alongside knowledge and other facts. [Directive 96/9/EC, Article 7](https://eur-lex.europa.eu/legal-content/EN/ALL/?uri=celex%3A31996L0009) separately concerns substantial extraction and reuse of qualifying databases. These are reasons for product diligence, not a conclusion about this specific client.

* Begin with the [Gutenberg catalogue](https://www.gutenberg.org/ebooks/offline_catalogs.html) and library or author-authorized offerings. Its [permissions guidance](https://www.gutenberg.org/policy/permission.html) distinguishes US status from other jurisdictions. For a second full catalogue, evaluate [Open Library bulk data](https://openlibrary.org/data) and its [licensing caveat](https://openlibrary.org/developers/licensing). For later paper search, [Crossref](https://www.crossref.org/documentation/retrieve-metadata/) distinguishes bibliographic facts from abstracts. Exclude covers, reviews, full text and abstracts until separately cleared.
* Record rights for metadata redistribution separately from access to the underlying edition. Treat historical Anna records as potential cross-references only after source-by-source review. No automatic import of its production databases, file locators, donation flows or accounts. No central book hosting, proxying, peer distribution or payment for privileged access.
* Default lists are real editorial decisions. Document who selects them and how to report a mistaken listing, request a correction or removal, and appeal. Propagate justified redactions to current defaults and future snapshots. Acknowledge that independent copies cannot be recalled. Obtain jurisdiction-specific advice before a public launch, including about ranking, links and third-party submissions.
* No history uploads, live search suggestions, remote covers or automatic public shelf activity. Even a remote query, thumbnail, social thread lookup or click can reveal interest. If a reader opts in, identify the recipient and separate reading identity from public participation. Never require a .bso name.
