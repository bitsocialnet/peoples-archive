# Public-domain catalogue

A list of 1,394,827 scanned books at the Internet Archive that may be shared, made on December 27, 2026. It is a list only. The books come from other readers over BitTorrent, or from archive.org when no reader has them.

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

`peoples-archive/catalogue/2` is made for lists of millions of books. `peoples-archive/index/1`, which the private trial uses, stops at 256.

**The manifest** is a small JSON file that names the parts.

| Field | Meaning |
| --- | --- |
| `schema`, `name`, `source`, `created` | `source` is always `archive.org` in this version |
| `rights` | Why these books may be shared, in which country, and up to which year |
| `count` | Total books in all parts |
| `parts` | `sha256`, `bytes` and `count` of each part, in order |
| `withdrawn` | Torrent IDs the publisher has taken back. A reader hides them |

**A part** is a gzip file of up to 20,000 books, stored as one array per column: `id`, `title`, `author`, `volume`, `year`, `language` and `btih`. The torrent ID is base64url. Books are ordered by how often the archive has served them, so the first part holds the most used ones and can be searched while the others load.

Each part is named by its own digest. It can come from anyone, and a reader can keep every part that a new manifest reuses. [`format.ts`](format.ts) runs in Node and in browsers and refuses anything outside this description.

**Not built yet:** publishing a manifest as a signed post, and sending the parts over BitTorrent. For now the catalogue travels inside the Mac app, and the web app gets the same parts from its own site.
