# Can a library outlive its first curators?

**Yes in a controlled trial. Keep People’s Archive as a small interoperability experiment.** In three runs on December 26, 2026, a new reader recovered the catalogue after the two original signers, their storage, their Bitsocial communities and the first backup disappeared. A new curator added an edition with a fresh key. The reader could refuse, keep searching, then accept it. Both macOS and a fresh Linux guest opened the same texts.

The result depends on a surviving copy, a way to reach it, and a decision about whom to trust. All three are real operating costs. This trial established neither an autonomous public network nor a unique reason to build a desktop app.

[Read the original transcript](../handoff/example/session.txt) · [Inspect all three catalogue rows](../handoff/example/editions.jsonl) · [Repeat the experiment](../handoff/README.md)

## What was already possible?

The [comparison](competition.md) and [native Zhicang trial](zhicang.md) preceded the new implementation. The Git and client controls below use the same test data as the new implementation.

| Question | Observed result |
|---|---|
| Can an existing library continue without its founder? | **Zhicang can.** A second standalone installation extended the history and a third imported it. Two surviving members of a 2-of-3 federation also succeeded. Losing one member of a 2-of-2 group stalled new commitments. We needed separate data to restore the catalogue and books. Its native pack feed did not give us an acquisition link to an individual edition. |
| Can a known peer tell us who could take over? | **Yes.** In a separate [Zhicang Netnews test](zhicang.md#can-an-existing-contact-introduce-a-new-publisher), four readers pinned different peers before either new publisher existed. Each reader with one pinned peer discovered a different valid continuation. Following both exposed the conflict. Our adapter still required a decision. |
| Is signed succession a new primitive? | **No.** [Stock Git](../handoff/git_control.py) restored the same catalogue through local [bundles](https://git-scm.com/docs/git-bundle), refused an unlisted SSH signer, checked ancestry, accepted the chosen signer and verified all three separately held works. The script enforced these steps. Fetching a bundle alone does not. This control had no community discovery or live transport. |
| Is offline search missing? | **No.** Unmodified Swarmholler and Vellum searched the recovered editions. OpenBookSearch’s Swarmholler adapter excludes Gutenberg IDs. Its [own Gutenberg adapter](https://github.com/zhuangbiaowei/open-book-search/blob/cc86d00ba4cb9cc593287b2ea86d023c0f99c6f3/packages/adapters/obs_adapters/gutenberg.py#L292-L409) found both records among six matches with all HTTP requests forced to fail. |
| What did curation add? | In the [Gutenberg control](../handoff/gutenberg_control.py), both records had the same title, no publication year and digital issue dates in 2012 and 2013. The individual records identify the [1818 printing](https://www.gutenberg.org/ebooks/41445) and [1831 printing](https://www.gutenberg.org/ebooks/42324). A curator made this distinction searchable offline in two other clients. It was hand-checked. |

That last difference is a possible reason for a small project. A reader who needs the 1818 text for a class should still be able to identify it after the person who researched the citation has left. An independent library should be able to reuse that research and publish the next entry.

## What happened in the trial?

1. **Start with two curator keys.** A signed an entry for [A Christmas Carol](https://www.gutenberg.org/ebooks/46). B retained it and added the 1818 *Frankenstein*. Each release used a fresh signing process. The initial reader policy pinned A’s signed record, B’s key for that exact parent and B’s record as a minimum checkpoint.
2. **Replace the forum at every step.** For each release a new private Bitsocial community accepted a crosspost through pkc-js. An observer on a different Kubo node received the community public key, read its feed and verified the crosspost and publisher. It reconstructed the history and each JSON Lines catalogue from IPFS blocks. The two nodes and their temporary data were then retired. The community had no challenge configured.
3. **Keep the data elsewhere.** A keeper received the signed history and separate IPFS CAR files for the two works over loopback hybrid BitTorrent. The origin directory expired. A second keeper copied the data from the first. The first then disappeared too. Only the second keeper supplied recovery data. Input texts used to prepare the trial remained outside this path.
4. **Recover cold.** A fresh Mac reader imported only the 2,359-byte history. Swarmholler found 1818. A lookup for its text failed in the empty IPFS store. On demand the keeper sent a CAR, the reader imported it into offline Kubo, checked the exact bytes and Gutenberg ID, and decoded the text. Zhicang’s OPDS parser found the edition. Our code passed the verified local file into its Library API and confirmed it could be read after reopening.
5. **Replace the editor.** C received the old history from the survivor, added 1831 and used its own key and a new hub. C’s store disappeared. The Mac rejected this valid but unapproved update and still found only 1818. After explicit selection of C for B’s exact record, both editions appeared and a replay of the old history was rejected.
6. **Repeat from a blank machine.** An ARM Linux VM started with software and the original public trust policy. It had no books, index, history, successor key, persistent disk, network adapter or shared directory. It requested data over a serial channel. The Mac used a separate empty IPFS store and fetched the requested data from the remaining keeper. The guest verified history, refused C until selection, queried both Swarmholler and Vellum, decoded all three texts and rejected rollback. Vellum imported the exact JSON Lines bytes covered by the signed digest.

## What the evidence supports

| Observation | Measurement |
|---|---|
| Three full runs with fresh identities | Three different curator keys, three disposable communities and 19 completed local BitTorrent transfers per run. Both peers reported payload traffic. |
| Catalogue after C | 728 bytes of JSON Lines, 3,941 bytes for all three signed releases including their rows. Every run produced the same [catalogue](../handoff/example/editions.jsonl) SHA-256, `d6e3e1e8f1adf6ad64ac87404ad2f6e0839c2c2f161d01de8915e6357f9a54c4`. |
| Signed history | The Mac and Linux guest agreed in each run. The first signed head was `0664dd17f79e356104621ef990e5954017364ca18d44e7fcc45ec92702576a56`. The repeats ended at `2b4c0ced136adb6e079c39b701488b6d3f8d7fed11e16500d9551de8d56e03d2` and `777d1af5c4801447ed1844db4a907cb93933db71a8e2c7d8c2206a60fe05f6ae`. New keys change the signed records. |
| Native reading | Run three additionally called Zhicang’s [manifest and chapter APIs](https://github.com/txmu/zhicang/blob/b0c671e5a7005cedfce1f3c7ffb97501bc52368c/reader_hub.py#L793-L872) after reopening. The reader returned the first 12,000 characters for each Shelley edition, with the corresponding title and Gutenberg ID. |
| Readable files | 182,250 + 438,113 + 465,869 = 1,086,232 bytes. The local texts include the Project Gutenberg notices. See the [terms](https://www.gutenberg.org/policy/license.html). No books are tracked in Git. |
| Withheld copies | A separate [offline replay](../handoff/check_example.py) with an empty shelf reported 0/3. With the 1831 file withheld it reported 2/3. Substituting 1818 under the 1831 filename also gave 2/3. Both citations remained searchable. Restoring the correct file gave 3/3. |
| Competing successors | [Nine tests](../handoff/test_reader.py) include two different valid children of B. Two readers could choose differently. Changing the approved key could not silently overwrite an already accepted sibling. |

The signed history and catalogue are replayable. The transcript records transient network and VM events. An offline replay cannot independently prove those events. The [79,823-record browser test](experiment.md) measured search separately. Only three texts took this entire route.

## Remaining dependencies

* **One physical Mac.** Different processes and a clean VM demonstrated software independence within one failure domain. No independent person has operated the survivor, accepted responsibility for refreshing it or maintained a competing collection.
* **A known starting point.** The harness supplies hub addresses, BitTorrent metadata, a peer endpoint and initial trust. The exact successor key arrives as a separate scripted choice. A real user still needs a trustworthy reason to select it. A withheld update can leave a fresh reader on an older valid checkpoint.
* **Client cooperation.** A small Python reader and ModelSwarm verified the PKC publications. Swarmholler queried a database we built. Vellum checked its imported source hash and indexed the unconverted rows. Neither client decided whom to trust. The Zhicang bridge explicitly connected two of its APIs. The trial did not find a ready-made equivalent across all four projects.
* **Finite storage.** Cold recovery requires someone to retain the bytes. A public name, hash, post or torrent descriptor cannot recover a vanished work. The project can distribute software without running a book host. This local test deliberately included separate participants that stored the works.
* **Narrow format.** The experiment handles one append-only collection, up to 16 revisions, 100 rows per revision, 2 MiB of history and 3 MB per English plain-text work. Old rows must survive unchanged. Corrections, withdrawals, multilingual matching, long histories and durable editor discovery remain open.

## Decision

**Follow-up.** This decision covered recovery alone. The later [cross-app experiment](cross-app.md) tested a different reason to start. See the [current recommendation](ecosystem.md).

**Skip the standalone client for now.** Test whether an independent maintainer can reuse one correction or edition distinction in an existing reader using only the signed data, public documentation and that reader’s own trust choice. Give them a conflicting alternative and an unavailable work. The strongest result would be that they maintain the next revision after we leave.

Use the same 20 ambiguous references for the existing tools, a signed Git bundle and a Bitsocial feed. Score wrong editions, justified uncertainty, time to choose and successful restores from another operator’s storage. If Git plus an existing reader serves the participants equally well, keep the simplest integration. A wider product needs evidence that people can find, evaluate and retain independent collections more reliably with it.
