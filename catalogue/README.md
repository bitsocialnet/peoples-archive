# Public-domain catalogue

A list of 1,394,226 scanned books at the Internet Archive that may be shared, made on December 27, 2026. It is a list only. The books come from other readers over BitTorrent, or from archive.org when no reader has them.

```sh
corepack yarn catalogue:fetch   # Fetch the metadata. 15 minutes, 115 MB. Finished ranges are kept.
corepack yarn catalogue:build   # Build the catalogue. Under a minute, 100 MB.
corepack yarn catalogue:covers  # Add covers of the 3,000 most used books. Optional, and slow the first time.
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

`peoples-archive/catalogue/3` suits a list of three books or of millions. The built-in catalogue uses it, and so does every list that an [indexer](../indexers/README.md) posts. `peoples-archive/index/1`, which the private trial uses, is older and stops at 256.

**The manifest** is a small JSON file that names the parts.

| Field | Meaning |
| --- | --- |
| `schema`, `name`, `about`, `created` | What the list is, in the publisher's words |
| `rights` | Why these books may be shared, in which country, and up to which year. Empty when the publisher says nothing |
| `count` | Total books in all parts |
| `parts` | `sha256`, `bytes` and `count` of each part, in order, and an IPFS address if it has one |
| `covers` | Packs of small covers, for the first books in the list |
| `withdrawn` | Torrent IDs the publisher has taken back. A reader hides them |

**A part** is a gzip file of up to 20,000 books, stored as one array per column: `id`, `title`, `author`, `volume`, `year`, `language`, `btih` and `files`. The torrent ID is base64url, and a year of 0 is unknown. For a book at archive.org, `files` holds the formats, because the archive names every file after its item. For any other torrent it holds the format, path and size of each file. Books are in the publisher's order, so the first part can be searched while the others load.

Each part is named by its own digest. It can come from anyone, and a reader can keep every part that a new manifest reuses. [`format.ts`](format.ts) runs in Node and in browsers and refuses anything outside this description.

**Covers.** A pack is a file of about 60 small pictures for books that stand next to each other, described in [`covers.ts`](covers.ts). It is served from the same place as the list, so nobody else learns which books are on the screen. For other archive.org books the apps ask archive.org, unless the reader turned that off, and keep what they get. Most books have no useful picture there: 885,311 of them are scans by Google, which start with Google's own notice. They get a plain cloth cover, drawn by the app.

**Several lists at once.** The apps search the reader's lists as one. A book that is in two of them appears once, as the first list describes it. [`shelves.ts`](shelves.ts) does this on the reader's own device.
