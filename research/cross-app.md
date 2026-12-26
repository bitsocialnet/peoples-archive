# Can people build a library while using other apps?

**Yes for sharing evidence. Collective editing and durable custody still need owners.** On December 26, 2026 two ordinary Seedit link posts and a 5chan reply became useful in a library reader. A new Seedit contributor disputed the date after the reader disappeared. Bitsocial Forum found the new dispute, and a separate Bitsocial Indexer retained the whole discussion. We put the evidence into Zhicang as local notes without using the People’s Archive reader.

[Open the offline replay](../cross-app/index.html) · [Initial question](../cross-app/question.md) · [Preserved trial log](../cross-app/example/session.txt) · [Run the experiment](../cross-app/README.md) · [What to build](ecosystem.md)

## A question with a checkable answer

Which *Frankenstein* should a seminar use to read Mary Shelley’s later introduction? The [earlier control](handoff.md#what-was-already-possible) found two records with identical titles and no useful print year in an offline search. The individual Gutenberg records already distinguish the [1818 printing](https://www.gutenberg.org/ebooks/41445) and the [1831 printing](https://www.gutenberg.org/ebooks/42324). A reader who knows these pages can settle the question without our app.

Our [source check](../cross-app/snapshot.mjs) matched both separately retained texts to the exact digests in the [previous signed catalogue](../handoff/example/editions.jsonl). Both put the print year on line 55. In #41445, the preface starts at 78 and the first letter at 149. In #42324, the introduction starts at 60, the preface at 269 and the first letter at 341. **Use #42324.** These line numbers apply to those particular plain-text copies. Neither votes nor signatures established those facts.

## What moved between clients

| Moment | What happened | What a reader gained |
|---|---|---|
| Before the library opened | Two fresh Seedit sessions posted normal title, body and link fields in separate communities. Gothic literature linked #41445 and mentioned Textual criticism by public address. Textual criticism linked #42324. | Two identifiable sources. No form, plugin, hashtag or account from People’s Archive. |
| A reader corrected the thread | A third session opened the first post in 5chan and replied with the #42324 URL in its text. | Evidence for **1831 inside a discussion of 1818**. An app that indexes only link posts misses it. |
| First library read | The reader received only the first community key as a content locator. The Discovery extractor found the second address in the signed text. ModelSwarm verified the three records. | The reader joined the post and the reply under #42324 and kept a path to the #41445 thread. |
| People’s Archive went away | Its process, RPC node and temporary store were gone. A new Seedit session replied to the second thread, incorrectly attributing #42324 to 1818. | An independent author could still contribute, including a signed mistake. |
| Forum and Indexer started cold | Forum opened the first group, showed the correction, and exposed the other address as text. The driver read that address and opened the other group. A separate Indexer process crawled both groups starting from the same first address. | Both found a fourth contribution which People’s Archive had never seen. Neither received the library’s capture or a list of publication IDs. |
| Both community hosts went away | After those stores and all RPC nodes disappeared, a fresh Indexer process opened its own SQLite database. | Its API returned both roots and both replies. The first three original JSON objects matched the live capture. A fresh verification of all four CIDs and signatures succeeded. |

**Controlled scope.** Four disposable contributors, two different community keys, one physical Mac and one test driver. All messages and the error were scripted. Every network client got a new store with private loopback connectivity to both hosts. That supplies transport peers, even though the readers started with only one community address. The hosts were still live for the new contribution and the two cold reads. The test did not publish into a vanished community. After the last outage, reading relied on an independent copy made in time.

There were two complete three-message pilot runs, then four complete four-message runs with fresh identities. The last two included the feed control. The first two four-message runs ended with dispute CIDs `QmZqXutajghKxuq7Br6JR42MKXzgqiTHqErNLTvwHM1Roq` and `QmaeRHKptoJjYjTssJv2ps8XZMkVD6e96bFGyBEQGrCiFo`. We kept the [third capture](../cross-app/example/session.txt) to reproduce the measurements below.

For the fourth run we exported commit `5254437` with `git archive`, rebuilt Seedit, 5chan, Forum and Indexer from the pinned sources with package downloads disabled, and repeated the trial including Zhicang. The last reply was `QmdkPRrbjCUTGzEJ6K2qu9Gbz5uW2qYBK3ixa3NJQgNYJj`. This still used local package caches, supporting sibling projects, a prepared Python environment and independently held book files on the same Mac. The temporary builds and fourth capture were discarded. Offline verification checks bytes, signatures and associations. The transcript records transient UI and outage events.

## What ordinary search would have missed

The [retained result](../cross-app/example/indexer.json) includes the original publication object from each returned row and the exact IDs for each query. The [test driver](../cross-app/indexer.mjs) calls the Indexer’s actual Fastify routes. The two searches for 42324 below use different fields.

| Query after the second outage | Results out of four | What appeared |
|---|---:|---|
| `q=Frankenstein` | 2 | Both root posts. Neither reply repeated the title. |
| `site=gutenberg.org` | 2 | Both root links. |
| `url=42324` | 1 | The root post about 1831. |
| `q=42324` | 2 | Both replies citing 1831 in their text. |
| `q=42324&url=42324` | 0 | The filters intersect. |
| Reference feed, `scope=all&algorithm=best` | 2 | Both root IDs, neither reply. The provider retrieved candidates over loopback HTTP from the restarted Indexer. |
| Group signed citations to #42324 by source ID | 3 | One root, the correction in the other thread and the later dispute. |

An informed client can union the two searches and verify the originals. The [Indexer’s FTS fields](https://github.com/bitsocialnet/bitsocial-indexer/blob/011d31985fab6cd66ac552545c248686b6800317/server/src/db/index.ts#L645-L649) and [link filters](https://github.com/bitsocialnet/bitsocial-indexer/blob/011d31985fab6cd66ac552545c248686b6800317/server/src/db/index.ts#L895-L909) explain the split. [The reference ranker](https://github.com/bitsocialnet/bitsocial-feed-provider/blob/018177d5c26bc892823e69f01dee67f0be799b55/src/indexer.ts#L37-L65) takes root posts. A feed can introduce a thread without ranking the evidence inside it. A reference can also outlive every node capable of serving it.

## Could Zhicang do the same thing?

**Yes, with a small importer for this sample.** [The Python control](../cross-app/zhicang_control.py) took only the four pairs of record ID and original object from the Indexer export, two independently identified texts and the pinned Zhicang code. It verified the IPFS CIDs using offline Kubo and the PKC signatures using standard Python libraries. It matched literal Gutenberg links separately, ingested both works and used Zhicang’s own [annotation methods](https://github.com/txmu/zhicang/blob/b0c671e5a7005cedfce1f3c7ffb97501bc52368c/reader_hub.py#L958-L984). A new interpreter opened the saved library. It found one note on 1818 and three on 1831, including the disagreement. The native chapter reader confirmed the introduction in the opening of the latter. This succeeded on all four full trials.

This is local reuse of reader notes. The importer is new test code. Zhicang did not automatically discover Bitsocial communities, decide whether to trust their contributors or publish a shared correction. It required no change to Zhicang, People’s Archive service, catalogue or ModelSwarm runtime. The [earlier test](zhicang.md) separately established that Zhicang already has signed discussion and succession mechanisms.

## Would any material arrive without staging a discussion?

**There is a real example in another format.** The [Infinipedia control](../cross-app/infinipedia.mjs) used its existing [verifier](https://github.com/bitsocialnet/infinipedia/blob/8daf2124d7e6227a3b9c243984b4529b36f3e1df/src/lib/edition.ts#L41-L73) and [signed issue](https://github.com/bitsocialnet/infinipedia/blob/8daf2124d7e6227a3b9c243984b4529b36f3e1df/public/editions/planetary-desk.json). From nine references it reconstructed [five distinct URLs with backlinks to exact article revisions](../cross-app/example/infinipedia.json). A Runyon paper and the IAU announcement each served three entries. Altering a URL failed verification. The issue has one editorial key. Three uses are useful connections, with only one editorial source.

The 20 separate [unsigned guides](https://github.com/bitsocialnet/infinipedia/blob/8daf2124d7e6227a3b9c243984b4529b36f3e1df/src/data/guides.ts) yielded 40 URLs, including those same two. The combined 43 unique links contained **zero** canonical Gutenberg book URLs. A book-only parser would have missed every source. This was an offline read of an existing signed file plus its pinned identity and baselines. There was no live IPNS lookup, independent takeover or verification of the bytes behind any of the links. The guides and the issue are curated examples from one app, not an estimate of people’s posting habits.

## What is actually verified?

- A separate [identity check](../cross-app/identity.mjs) created a disposable key with Infinipedia. Seedit, Forum and GitCommons imported the bare key, agreed on its public half and signed a harmless local test sentence verifiable with Infinipedia’s public key. ModelSwarm, pkc-js and Infinipedia agreed on the address. This is code-level interoperability. No shared login, private profile data transfer or service was tested. The browser trial itself used separate accounts.
- The [reader](../cross-app/reader.mjs) checks the source CID, signature, expected community key and direct reply’s parent and root. It joins a single canonical Gutenberg URL in a link field or plain text to one of three known records. It rejects ambiguous targets in the tested cases. It ignores unsigned search summaries. [Seven tests](../cross-app/reader.test.mjs) cover repetitions, missing parents, wrong communities, altered records, the later dispute and selection of individual groups.
- The [live reader](../cross-app/collect.mjs) observes community state and deliberately limits this exercise to a complete small page, ordinary unedited threads and direct replies. The archived proof covers the **original publications**. The Indexer [reduces nested replies in public updates](https://github.com/bitsocialnet/bitsocial-indexer/blob/011d31985fab6cd66ac552545c248686b6800317/server/src/db/index.ts#L296-L342) to respect removals. A served parent update can therefore lose its verifiable signature. Original signatures alone cannot certify current acceptance, moderation, freshness or completeness.
- The per-post group exposed two thread aliases without wallet fields. In the ordinary group both Seedit records included public wallet proofs generated for disposable identities. The test neither used a real wallet nor verified payment or reputation. The replay omits wallet values. Its group and app labels are observations from the test, not signed client identities. The warning on the false claim is editorial.
- Unmodified browser bundles used supported node configuration with accounts isolated from real profiles. The replay is static. Chromium, WebKit and Firefox tested both snapshots, both group filters, the two-way thread jump, evidence and record disclosures across 320–1440 px with no external requests. The browser does not reverify the snapshot. No production service, user study, public network or BSIP-23 conformance is claimed.
