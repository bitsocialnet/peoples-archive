# Evidence from the local study

December 26, 2026. Three independent experiments. The HTML has no network service and does not verify signatures itself. The signing test runs separately. The desktop database experiment reads the same data but builds its own disposable index.

The later [curator handoff](handoff.md) used a separate three-work sample with actual private community delivery, repeated recovery and a Linux guest. Its results cannot be extrapolated to all 79,823 records.

## 1. Can a reader tell two editions apart?

Open [the compact study](../study/index.html) in a browser. The larger rendition on the original Mac is `local/peoples-archive.html`, a single file with its own data. Use the slash key to search. Try *Frankenstein*, then limit the catalogue to Wikisource and the format to Metadata. Switch back to all catalogues to try *Dante* or *Austen*. Saved items and notes live in this browser when local storage is available. Do not rely on this prototype for permanent or confidential records.

* The [Gutenberg weekly CSV](https://www.gutenberg.org/ebooks/offline_catalogs.html) retrieved December 26 was 21,303,820 bytes. SHA-256 was `585d9527f0e569be358c8941a811431c62794e22773bbb8088c1c464073c2841`. Its server reported December 20 as the last modification. There were 79,823 unique IDs including 78,572 text entries, 1,114 sound entries and other formats. We project just ID, title, contributors, language and type. No covers, books or audio. A future feed can change.
* The CSV gives [#84](https://www.gutenberg.org/ebooks/84), [#41445](https://www.gutenberg.org/ebooks/41445) and [#42324](https://www.gutenberg.org/ebooks/42324) the same title, author, language and media type. Gutenberg's individual records distinguish the 1818 and 1831 print editions. The CSV's issue dates for those two are in 2012 and 2013. Using them as publication years would produce a confident but incorrect comparison.
* The [Wikisource versions list](https://en.wikisource.org/w/index.php?title=Frankenstein,_or_the_Modern_Prometheus&oldid=12297017) adds an 1823 lead. Three entries are manually described, and exactly two edition matches are hand-curated. This is a tiny second source, with no automatic entity resolution. The [Frankenstein Variorum](https://frankensteinvariorum.org/) is an example of a richer resource an edition specialist could point readers to.
* The complete study starts from 79,826 records and groups two pairs. Its default query returns 10 results from 12 records. The compact copy has 25 Gutenberg rows and three Wikisource entries. The initial expectation of nine results failed on the full sample. A contributor to record 10414 is A. F. Frankenstein. Title hits now precede contributor-only matches, which remain discoverable.

Headless Chromium and WebKit opened both sizes offline in isolated contexts. The checks exercised exact Gutenberg ID, source, language, media type, no results, paging on the larger file, mobile navigation at 375 px, note separation, saved items after reload and zero external page requests. The larger file was 9,519,658 bytes after renaming. Two measured runs took 0.21 seconds from starting navigation to the load event in each engine. Across six warm example searches per engine per run, synchronous input handling took 3.8–9.2 ms in Chromium and 5–7 ms in WebKit. Those times exclude painting and are observations on this Mac, not performance targets. Provider navigation is intentionally outside this test.

## 2. Can Bitsocial carry useful proof without carrying every record?

Yes, for an offline message exchange. [The test](../study/verify-pkc.mjs) used three ephemeral signers and native pkc-js comment creation, with data persistence disabled and the configured transports empty. It used the real [ModelSwarm wire encoder](https://github.com/bitsocialnet/modelswarm/blob/14c2a9ab158292318d0204e8e4c5e7dc198e6273/cli/src/modelswarm/bridge/protocol.mjs#L83-L85) and [publisher, thread and reply verifiers](https://github.com/bitsocialnet/modelswarm/blob/14c2a9ab158292318d0204e8e4c5e7dc198e6273/src/lib/discussion-client-protocol.ts#L186-L241). It did not borrow a real user's identity.

| Observation | Result |
|---|---|
| Gutenberg rows as compact JSON | 9,491,056 bytes, outside PKC |
| Signed native announcement with manifest digest | 611 bytes with the new schema name |
| Test curator → hub crosspost → reader correction identifying #41445 | Publisher, thread, author and reply association verified |
| Changed byte, shortened snapshot, unexpected publisher, reply assigned to the publisher post instead of the hub thread | All rejected |

The announcement commits to a manifest containing the data digest, length and row count. The test does not sign the surrounding app, hand annotations or the original publishers' work. It checks fixtures representing records with a depth value supplied locally. No challenge, community acceptance, public posting, durable pinning, independent replication, current moderation or delivery was tested.

Node 26.12.1. ModelSwarm at 14c2a9a declares pkc-js 0.0.194 while its main checkout had 0.0.174 installed. The sibling pkc-js source was 0.0.198 at 49a96e5. I tested actual packages 0.0.198 and 0.0.194, both successfully. A direct run with the 0.0.194 worktree initially failed because the native better-sqlite3 binding was absent. For that version I used an isolated temporary copy of the bundled package and the already-built matching better-sqlite3 12.9.0 from a different installation. No sibling dependency tree was changed. This does not certify either application's normal install or build.

## 3. Can the old catalogue survive a bad update?

[The SQLite experiment](../study/restore.py) built a five-field local index on SQLite 3.55.0, using FTS5 on title and contributor. It occupied 16,986,112 bytes for 79,823 rows. One run took 0.334 s to verify the digest, parse and build the index after reading the payload and determining the expected count. It reopened read-only and returned all three English text IDs. A truncated update failed before import. A replacement with a valid digest but false count failed *after* rebuilding the table inside the transaction. Reopening returned the same three results in both cases. This tests rollback, not a physical power failure or a concurrent writer.

Rough sizing at this sample's 213 bytes per indexed row would give 2.13 GB for 10 million rows and 21.3 GB for 100 million, before a second generation, raw data, extra fields, indexes or language differences. This linear calculation is a planning check only. Try selected collections and an explicit disk budget before a full-corpus download. Measure real multilingual data, cold starts, peak staging space and interrupted updates before promising scale.

After the rename, the installed Chromium revision for ModelSwarm was missing and WebKit could not launch in the sandbox. The existing Chromium 1254 and WebKit 2368 installations passed both sizes outside that sandbox. The first SDK directory used a Node 22 native SQLite build. The Node 26 run succeeded with another existing 0.0.198 installation and required no dependency changes. Browser storage can be tied to the original file URL. The fallback can only read earlier notes when that storage remains accessible.

## Reproduce

From the repository root. The compact copy and Python restore test need no package install. The full rebuild uses the [catalogue CSV](https://www.gutenberg.org/cache/epub/feeds/pg_catalog.csv). It checks the reference examples before replacing the ignored local HTML. The exact input is retained outside Git on the original Mac as `local/pg_catalog-2026-12-20.csv.gz`. Decompress it to obtain the CSV with the digest above. New totals can change the example assertions.

```sh
python3 study/restore.py
python3 study/build.py /path/to/pg_catalog.csv
python3 study/restore.py local/peoples-archive.html
node study/check.cjs chromium /path/to/project-with-playwright
node study/check.cjs webkit /path/to/project-with-playwright
node study/verify-pkc.mjs ../modelswarm /path/to/project-with-pkc-js local/peoples-archive.html
```

The browser checks require installed Playwright and its matching browser. The PKC test needs Node with TypeScript stripping, a ModelSwarm checkout with installed dependencies, and a working pkc-js installation in the second directory. Omit the HTML argument to test the compact data. The local browser study searches in memory. All runtime dependencies for that experience are embedded.
