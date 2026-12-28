# Public-domain catalogue

A list of 1,394,226 scanned books at the Internet Archive that may be shared, made on December 27, 2026. It is a list only. The books come from other readers over BitTorrent, or from archive.org when no reader has them.

```sh
corepack yarn catalogue:fetch   # Fetch the metadata. 15 minutes, 115 MB. Finished ranges are kept.
corepack yarn catalogue:build   # Build the catalogue. Under a minute, 100 MB.
corepack yarn electron:build     # Package it inside the Mac app.
```

Everything goes to `local/catalogue/`, which Git ignores. Give `build.ts` the same metadata and date (`node catalogue/build.ts local/catalogue/archive-org OUT 2026-12-27`) and it writes the same bytes, so anyone can check a build.

## Which books

A book is listed only if all of these hold.

1. The Internet Archive marks it `NOT_IN_COPYRIGHT` and offers a torrent.
2. Its year is 1930 or earlier, which is the public-domain line in the United States during 2026. [`CUTOFF`](archive-org.ts) moves forward each January 1.
3. Nothing in its record contradicts that year. This removed 13,534 items.

The third rule matters. The archive's year is sometimes that of the first volume of a series, or a placeholder. Harold Nicolson's *Friday Mornings, 1941-1944* is filed under 1807, and Massachusetts laws from 1945 under 1663. A book is left out when its title, volume or identifier names a year after 1930, or when an author was born too late to have written it.

**These rules reduce mistakes. They do not prove that every book is free to share.** Other countries have other rules, and a wrong year with nothing to contradict it still gets through.

## Format

`peoples-archive/catalogue/3` and `peoples-archive/catalogue/4` suit a list of three books or of millions. The built-in catalogue uses `catalogue/3`, and every list that an [indexer](../indexers/README.md) posts uses `catalogue/3` (for BitTorrent-backed items) or `catalogue/4` (adding open-access HTTPS file locators, optional file SHA-256 digests, and DOIs). `peoples-archive/index/1`, which the private trial uses, is older and stops at 256.

## Open-access importers and sharded collections

Build ready-to-publish catalogues (or sharded `peoples-archive/collection/1` sets) from modern open-access and public-domain sources:

```sh
corepack yarn catalogue:import gutenberg default local/gutenberg --shard-by language
corepack yarn catalogue:import opds https://standardebooks.org/feeds/opds/all local/standard-ebooks --namespace se
corepack yarn catalogue:import openalex works.ndjson local/openalex --shard-by year --shard-size 100000
corepack yarn catalogue:import arxiv feed.xml local/arxiv
corepack yarn catalogue:import doab doab.csv local/doab
```

Use `--shard-by size|language|year` and `--shard-size <n>` to split large datasets into independently verifiable shards (`collection.json` + per-shard `manifest.json` and `.part` files) that load smoothly on both Mac and web. Readers can open any hosted `collection.json` or mirrored `manifest.json` directly inside the app via **Indexers → Browse collection** and subscribe only to the shards they want.

**The manifest** is a small JSON file that names the parts.

| Field | Meaning |
| --- | --- |
| `schema`, `name`, `about`, `created` | What the list is, in the publisher's words |
| `rights` | Why these books may be shared, in which country, and up to which year. Empty when the publisher says nothing |
| `count` | Total books in all parts |
| `parts` | `sha256`, `bytes` and `count` of each part, in order, and an IPFS address if it has one |
| `covers` | Packs of small covers for books from other torrents, if the publisher adds any. The built-in list has none |
| `withdrawn` | Torrent IDs the publisher has taken back. A reader hides them |

**A part** is a gzip file of up to 20,000 books, stored as one array per column: `id`, `title`, `author`, `volume`, `year`, `language`, `btih` and `files`. The torrent ID is base64url, and a year of 0 is unknown. For a book at archive.org, `files` holds the formats, because the archive names every file after its item. For any other torrent it holds the format, path and size of each file. Books are in the publisher's order, so the first part can be searched while the others load.

Each part is named by its own digest. It can come from anyone, and a reader can keep every part that a new manifest reuses. [`format.ts`](format.ts) runs in Node and in browsers and refuses anything outside this description.

**Covers.** For a book at archive.org the apps show the archive's own picture, straight from its address. Nothing is copied into the catalogue. Most books have no useful picture there: 885,311 of them are scans by Google, which start with Google's own notice. They get a plain cloth cover, drawn by the app. An [indexer](../indexers/README.md) can add covers for books from other torrents. They come in packs of about 60 small pictures, described in [`covers.ts`](covers.ts) and served from the same place as the list.

**Several lists at once.** The apps search the reader's lists as one. A book that is in two of them appears once, as the first list describes it. [`shelves.ts`](shelves.ts) does this on the reader's own device.
