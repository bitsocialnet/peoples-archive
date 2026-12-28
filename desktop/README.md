# People’s Archive for macOS

The app searches a [built-in library](#built-in-library) of 1,394,226 public-domain books and downloads them from the public internet. It reads [other people's collections](../indexers/README.md) of books, papers, music, films, images and software, and can host [your profile](#profiles). The [private trial](#try-the-private-trial) shows how independent catalogues survive the loss of their publishers, with three Gutenberg texts, real network processes and one physical Mac.

[Recorded run](example/acceptance.txt) · [Test code](tests/acceptance.py) · [Discovery code](src/bitsocial.ts) · [Torrent worker](python/torrent.py)

![Covers, edition details and readers’ messages in the packaged application](example/browse.png)

## Built-in library

The [catalogue](../catalogue/README.md) ships inside the app. On first launch a [separate thread](src/store-worker.ts) loads it into a [SQLite word index](../catalogue/store.ts) at `~/Library/Application Support/People’s Archive/search/`, about 320 MB. The most used books can be searched after 0.2 seconds and all of them after about 18. Later launches take under 0.1 seconds. On an Apple silicon Mac a search then takes 5 to 25 ms. The index is a cache, and deleting it is safe.

**Downloads** run in a [Python and libtorrent worker](python/public.py) that is given only an archive.org item name and a torrent ID.

1. It asks archive.org and the public DHT for the torrent’s file list. A list whose ID differs from the catalogue’s is refused.
2. It picks the one file you chose. Only the pieces of that file are fetched.
3. Readers get a three-second head start. They are found through the DHT, the archive’s trackers and the [WebSocket trackers](../src/lib/network.ts) that browsers use. After that, missing pieces come from archive.org over HTTPS, four requests at a time. Redirects outside archive.org are refused.
4. Each piece is checked against the torrent, then again as it sits on disk. The file must also look like its format.

Books are saved in `library/items/<torrent ID>/` with a receipt that says how many bytes came from readers and how many from the archive. **Read** opens the text in the app. Everything else opens in the Mac’s default app for it. Both check the file’s SHA-256 first.

**Share book** offers the saved files to anyone on the public network until you stop it or quit, for at most 24 hours. It works on a copy, so it cannot change your files. While a book downloads, readers can already get pieces from you.

Other readers and archive.org see your IP address. Search terms stay on the Mac. The plain text is machine-read from the scans, so it contains errors.

Set `PA_CATALOGUE` to another folder made by `catalogue/build.ts` to use that one, or to nothing to start without a catalogue.

## Profiles

**Community** makes and opens [profiles that people host themselves](../profiles/README.md). [`people.ts`](src/people.ts) starts the Kubo 0.43.2 that ships inside the app, only while you have a profile or follow one. Everything is in `~/Library/Application Support/People’s Archive/people/`. The profile's key is a file there that only your account on the Mac can read. macOS does not encrypt it separately, so use FileVault.

**Settings** has two choices, both off at first: keep running when the window is closed and, with that on, open at login.

## Try the private trial

[Set it up](#set-up-the-private-trial), then run `corepack yarn electron` from the repository root to build the app and open it in place.

1. Open **Collections** and choose **Try it** under **See how it survives**, then **Start private trial**. Leave the app in its build folder so it can locate this checkout’s trial companion. On a later launch, use the connection button beside the search box or **On this Mac** to start a new trial.
2. Wait for **Bitsocial connected**. Open **Collections**. The original, First Editions, should still have a signed post. Its IPFS catalogue is unavailable. Northstar Library and Riverbank Books should each show two editions.
3. In **Browse**, search for `Frankenstein 1831`, `Mary Shelley` or `42324`. **Technical details** shows the signed publisher key, post CID, catalogue CID, hybrid torrent IDs and expected digest. Two catalogues list the 1818 edition. The selector chooses whose metadata to use. Any peer with matching pieces can supply the bytes.
4. Choose **Download with BitTorrent**, then **Read book**. Use **⌘F** in the book or catalogue. The reader offers reflow and original line breaks. **Show in Finder** reveals the unmodified file. Search and reading stay local.
5. Optionally select **Share book** and confirm. Sharing uses a checked copy until stopped, at most 24 hours. Quit to stop the private nodes. Reopen **On this Mac** offline. Starting another trial creates new keys, DHT endpoints and storage. An earlier download can join a current swarm only if the edition, digest and both torrent IDs agree.

**Settings** (**⌘,**) changes how the app looks. Changes show at once and stay on this Mac.

- **Browse layout.** Covers and details, Conversation, List with filters, Table or Shelves. Cover size is separate.
- **Navigation.** A narrow sidebar, a wide sidebar or a top bar.
- **Theme.** Eight built-in themes, each light and dark, and up to 24 of your own. A custom theme sets five colours. If two of them are hard to read together, the app shifts them until text has a contrast of at least 4.5 to 1.

**What readers say** shows signed messages from the directory community that link to an edition. The trial publishes three from disposable “Trial reader” accounts.

The trial begins only on request. For another compatible directory, choose **Use my own Bitsocial node** on the first screen or open connection settings. Enter the community’s Ed25519 public key and the authenticated `ws://127.0.0.1:PORT/KEY` address of a trusted local pkc-js node. The credential stays in memory. An independently configured node can use its own network. This build restricts book traffic to loopback. No public directory has been set up.

## What survived

| Step | Evidence |
| --- | --- |
| Preserve | First Editions publishes a catalogue and seeds Gutenberg [#42324](https://www.gutenberg.org/ebooks/42324). A separate acquisition node finds the signed post, gets the IPFS snapshot and receives 465,869 bytes via BitTorrent. Northstar independently repacks the retained file and signs a new catalogue. |
| Remove the original | Stop its PKC RPC, Kubo daemon and seed. Retire that data directory and the acquisition node. A new reader starts with an empty profile, fresh Kubo store, local PKC RPC and the directory public key. The only configured IPFS peer is the directory host. |
| Recover | The packaged GUI discovers three publisher keys, verifies two snapshots and finds three distinct editions. Northstar uploads 465,869 bytes. The GUI receives the same count and verifies the whole 1831 text against the pre-existing [edition pin](../handoff/editions.py). |
| Retire the other publishers | The test checks the first reader’s Kubo blockstore for the two fetched snapshots and **explicitly pins** them. It stops both remaining publisher nodes and all their seeds and removes their storage. In the first desktop the user opts into seeding the 1831 text. |
| Start another reader | A second packaged process with a new profile and its own PKC/Kubo node receives only its connection and the same directory key. It recovers the same signed post, gets the retained catalogue and finds the first desktop by DHT lookup. It receives 465,869 bytes and matches the original whole file. No seeder address passes between the test clients. |
| Lose every copy of a different text | [#46](https://www.gutenberg.org/ebooks/46) stays searchable. Cancellation and a no-seed timeout leave no additional saved book. After all network processes exit, the saved 1831 edition still opens and in-book search works. |
| Choose a second source | A separate one-click trial selects Riverbank’s catalogue for the [1818 printing](https://www.gutenberg.org/ebooks/41445), checks all 438,113 bytes and reopens it offline. |

The most demanding steps run in the automated test. The interactive trial leaves the two surviving publishers online until you quit. Explicit catalogue pinning is a lab action. Clicking **Share book** shares the book only.

## How it works

- **Bitsocial discovery.** Each indexer uses a different signer, PKC node and Kubo store. An ordinary community post carries a `peoples-archive/index/1` header with a name, revision, snapshot CID, size, count and SHA-256. The reader subscribes to the directory via pkc-js JSON-RPC. It uses the node’s membership and moderation view, then verifies each post’s raw CID, author signature, signed fields and community with [ModelSwarm’s verifier](../protocol/records.ts). An authentic key can publish bad metadata. Verify keys independently.
- **IPFS catalogues.** The reader uses `fetchCid` to get each snapshot and checks its CID, size, digest and book schema. A fork at the highest visible revision is refused. A previously verified copy can cover a temporary fetch failure for the exact same signed post. Edition identity includes the work metadata and file digest. Search runs against local data only.
- **Readers’ messages.** The [reader](src/talk.ts) checks each post and direct reply with ModelSwarm’s verifier. It attaches a message to an edition only through an exact `https://www.gutenberg.org/ebooks/N` link, in the message or in the post it answers. Display names are chosen by their authors, so the key is shown beside each one. Messages stay in memory and are read again on every connection, so a removal by the community takes effect.
- **BitTorrent delivery.** The [publisher](lab/network.py) uses ModelSwarm’s hybrid packer. Snapshot rows carry metainfo, both infohashes, a file digest and shared private DHT bootstrap ports. There are no book-specific endpoints. The worker uses [BEP 5 peer discovery](https://www.bittorrent.org/beps/bep_0005.html), [read-only DHT clients](https://www.bittorrent.org/beps/bep_0043.html) and libtorrent. ModelSwarm checks the hybrid layout. Only `pg-N/book.txt` is allowed. No trackers, web seeds, PEX, HTTP fallback or public DHT bootstrap are used. A stale endpoint can appear before its successor. The downloader keeps looking for up to 28 seconds while retaining the same transfer.
- **Local custody.** The app checks both torrent IDs, length, SHA-256, UTF-8 and the Gutenberg number before publishing a completed file into its library. It checks bytes again on open and before sharing. Only the test independently compares against [known Gutenberg digests](../handoff/editions.py). For a new catalogue the publisher supplies the expected digest. Files, source receipts and the catalogue cache live under `~/Library/Application Support/People’s Archive/library/` in a normal launch. Tests use disposable profiles.

## Rebuild and verify

Building needs Apple silicon, macOS 15 or newer, Node 24.2 or newer, [uv](https://docs.astral.sh/uv/) and Kubo 0.43.2 on PATH as `ipfs`, which is copied into the app. Run everything from the repository root.

```sh
corepack yarn install
corepack yarn electron:build
```

The [builder](build.ts) packages the shared [interface](../src), the TypeScript in [src](src) and the [Python workers](python) with Electron 44.10.1 and Kubo 0.43.2. The app is 565 MB: Electron takes about 300, the catalogue 101 and Kubo 71. It checks the Electron archive’s SHA-256, adds the fonts and licences, and signs the app ad hoc. It never submits to Apple. The [runtime step](runtime.ts) has uv install CPython 3.11.15 and libtorrent 2.1.1 into `local/`, with the [expected digests](python/requirements.txt). This development build depends on a trusted checkout. Rebuild after changing the code or moving the repo.

### Set up the private trial

The trial and the tests that start private nodes also need the [handoff setup](../handoff/README.md#prepare-and-check-the-existing-projects) for `local/lab-env` and the three pinned texts in `local/readers-sources`. Only the explicit edition setup fetches missing texts.

### Tests

```sh
corepack yarn test
node desktop/tests/library.ts --network
node desktop/tests/people.ts
corepack yarn test:talk
local/lab-env/bin/python -Bu tests/indexers.py
local/lab-env/bin/python -Bu desktop/tests/late.py
local/lab-env/bin/python -Bu desktop/tests/acceptance.py
node desktop/tests/trial.ts
NATIVE='local/desktop/People’s Archive-darwin-arm64/People’s Archive.app/Contents/Resources/native'
local/lab-env/bin/python -Bu desktop/tests/discovery.py "$NATIVE"
"$NATIVE/python/bin/python3.11" -IBS desktop/tests/public.py "$NATIVE"
```

[library.ts](tests/library.ts) drives the built-in library. With `--network` it also downloads one 1901 book of about 300 KB and compares both formats with known digests. It never shares. [public.py](tests/public.py) runs the download worker against a stand-in archive on this Mac: readers only, archive only, a rebuilt item, altered files, missing files, redirects elsewhere and cancellation. [people.ts](tests/people.ts) makes, follows and deletes a profile in the built app, closes its window and opens the profile in a browser. [tests/indexers.py](../tests/indexers.py) posts lists in a private community and adds them in both apps. [tests/web.ts](../tests/web.ts) runs the same worker against real browsers, in both directions. The other tests run without the catalogue.

The tests create private nodes, open real app windows and use separately stored texts. Screenshots go to `local/desktop/screens/`. The [appearance checks](tests/appearance.ts) run inside the one-click trial. They go through every layout and navigation style at two window sizes, then a custom theme and a restart. The [late-seed regression](tests/late.py) launches a replacement only after the first DHT response names a dead seed. The worker checks include swapped catalogues, altered posts, malformed torrents, wrong hashes, cancellation, a corrupted local file and cleanup. The signed posts, keys and CIDs change with each run.

## Boundaries

The app downloads one book at a time and does not resume a cancelled download. A file may be up to 2 GB. Sharing with people outside this Mac has not been tested, and neither has a download that public readers supplied.

The trial’s signed catalogues are small and local. Its limits are one known directory, three pages, 96 candidate posts, 24 indexers, 192 KiB per snapshot, 256 rows per snapshot, one transfer at a time and 16 MiB per Gutenberg text. Messages are limited to 64 posts and 200 direct replies. The app reads messages but cannot post in a community, and it cannot restart an indexer that went offline. The development trial uses separate keys, processes and stores under one operator. It demonstrates loss of publishers while the directory, routing infrastructure, catalogue replicas and a seed survive. It does not establish independent adoption, public reachability, redundancy across machines, directory succession, permanent availability or Anna’s Archive scale. The earlier [cross-app citation demonstration](../cross-app/README.md) remains separate. No public service, registry update or public swarm is involved.
