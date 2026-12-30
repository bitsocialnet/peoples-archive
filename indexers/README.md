# Share a collection

A collection is a list of files: books, papers, music, films, images and software, or a mix. You don't need a server or an account to share one. **The app does it for you:** open **Collections**, add your files, then choose **Share with others** in the collection's menu. It posts the collection in a [Bitsocial](https://bitsocial.net) community, and people who add it see your files in their searches.

This guide is for doing the same from the command line, for large collections, and for covers. The commands and the code call whoever shares a collection an *indexer*.

You need [Node.js](https://nodejs.org) 24.2 or later and a copy of this repository:

```bash
corepack yarn install
```

## 1. Make a list

Name a folder for the list, give the list a name, then say what goes in it:

```bash
corepack yarn indexer make ~/my-list --name "Early comics" --about "Newspaper strips, 1890 to 1930" ~/Books/Comics
```

You can mix these:

| What you have | What to type | What happens |
| --- | --- | --- |
| Something at archive.org | A link or an item name | The tool reads the title, author, kind and formats from the archive |
| A torrent | The `.torrent` file | Every file inside that the app knows is listed. Private and v2-only torrents don't work |
| Your own files | A folder | The tool makes a torrent for you to share |
| Many of the above | A `.txt` file with one per line | The same as typing them all |

For torrents and folders, the tool guesses titles from file names such as `Winsor McCay - Little Nemo (1905).cbz`. It writes its guesses to `books.csv` in your list's folder. Correct them in any spreadsheet and run the same command again. Files that differ only in their ending, such as `Emma.epub` and `Emma.pdf`, become one book with two formats.

The kind decides which page of the app shows a file. The tool guesses it from the format, and the `kind` column of `books.csv` can correct it. Every PDF is a book until that column says `paper`.

| Kind | Page | Formats |
| --- | --- | --- |
| `book` | Books | EPUB, PDF, plain text, MOBI, AZW3, DjVu, CBZ, CBR, FB2, DAISY |
| `paper` | Research | PDF, plain text, EPUB, DjVu |
| `music` | Music | MP3, FLAC, Ogg, M4A, WAV |
| `film` | Film | MP4, WebM, Ogg, Matroska, AVI |
| `image` | Images | JPEG, PNG, TIFF |
| `software` | Software | ZIP, TAR.GZ, ISO, Git bundle |

For music, a folder such as `Bessie Smith - Downhearted Blues (1923)` gives every recording in it an artist, an album and a year.

**Covers** are optional. Put a small JPEG, PNG or WebP picture next to a file in your folder, with the same name: `Emma.jpg` for `Emma.epub`. About 200 pixels wide is enough, and 60 KB is the limit. Covers are too large for a post, so they need a website (see [Longer lists](#longer-lists)). Items from archive.org get their covers from there, and the app draws a plain one for the rest.

## 2. Share the files

A list only says where files are. Somebody has to share them:

- **archive.org** shares its own.
- **For a folder**, open the `.torrent` file from your list's folder in a BitTorrent program and keep it running. People with the Mac app can then get the files, and those who do can share them too.
- **Browsers** can only get files from people whose program supports WebTorrent, such as this project's Mac app.

## 3. Post it

```bash
corepack yarn indexer post ~/my-list --to community-name.bso
```

Before it posts, the tool says whether the community is made for collections, shows its rules and asks you. It also passes on anything the community asks, such as a captcha. Post where collections are welcome, or in a [community of your own](https://github.com/bitsocialnet/bitsocial-cli).

The first time, it makes a key in `~/.peoples-archive/indexer.key`. **Keep a copy.** You need it to update your lists, and anyone who has it can post as you.

### Longer lists (HTTPS or IPFS)

A post holds about 300 books from archive.org, or about 170 of your own in two formats. For more, you have two choices:

1. **HTTPS host:** put the list's folder on any website that lets other sites read its files (with `access-control-allow-origin: *`, as GitHub Pages does), then pass `--at`:

```bash
corepack yarn indexer post ~/my-list --to community-name.bso --at https://example.org/my-list/
```

The tool checks that website first. Add `--at` more than once to name several copies, so the list survives if one disappears. Nobody who hosts a copy can change the list, because the post names its exact contents.

2. **Self-hosted IPFS via Kubo:** pin the parts and manifest to a local Kubo API and post `ipfs:<cid>` with zero web server required:

```bash
corepack yarn indexer post ~/my-list --to community-name.bso --ipfs http://127.0.0.1:5001/api/v0
```

The Mac app can do this too, under **Large collections** when you share one.

## Copy a collection, or bring one back

In the app, the menu of every collection has **Download a copy**. It saves the verified `manifest.json`, `.part` and `.covers` files as a folder on a Mac, or as a `.zip` in the browser. When whoever shared a collection is gone, **Bring it back** posts your copy again under your own key. The parts keep their SHA-256 digests, so readers who have them don't download them again.

From the command line:

```bash
corepack yarn indexer mirror community-name.bso "Early comics" ~/mirror-folder
corepack yarn indexer continue ~/mirror-folder --to community-name.bso --at https://your-mirror.example/comics/
```

## Share it as a link

You don't need a community for this. Serve a sharded `collection.json` (built with `corepack yarn catalogue:import --shard-by ...`) or a mirrored `manifest.json` folder over any HTTPS host with CORS enabled (`access-control-allow-origin: *`). Readers paste the address into **Add a collection** and pick the parts they want, for example by language or year. Every shard manifest and `.part` file is verified by SHA-256 before indexing, and can still be copied or shared again later.

## 4. Change it

- **Update:** make the list again with the same name, and post it again. The post stays the same one, with its votes and comments, and readers' apps replace the old list.
- **Withdraw one file:** leave it out, and add `--withdraw` with its torrent ID. Lists with withdrawn files need a website.
- **Take the list back:** `corepack yarn indexer take-back <post> --to <community>`. Everybody's apps stop showing its files when they next check. Copies of a public post can stay around.

## Run a community for collections

People see whether a community is made for collections, not made for them, or whether nobody can tell. The apps decide from its own settings and recent posts, and never block one. If yours is, say so in its settings:

```bash
bitsocial community edit your-community.bso --suggested.uiType books
```

`books` is this project's own proposal, not yet a standard, so other apps ignore it. Browsers can only load a community that has a [public address or a seeder](../profiles/README.md#in-a-browser).

## How people add you

Give them the community's address and your indexer key. In the app they choose **Add a collection** and enter the address. Under **Check who shared these** the app shows the key behind each collection, so they can tell yours from an imitation. A link to `#collections/<address>` in any copy of the web app opens that dialog.

## Before you start

- Your posts are public and signed with your key. While you share books or post, others can see your IP address.
- You are responsible for what you list. This project only lists works it believes are in the public domain, and the rules differ between countries.
- A community's moderators can remove your post. You can post the same list elsewhere.

The formats are described in [post.ts](post.ts) and [format.ts](../catalogue/format.ts).
