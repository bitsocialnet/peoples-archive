# What went away on December 16?

Checked December 26, 2026 (extended December 29, 2026 with full blog archive and court-docket review in [annas-blog-and-lessons.md](./annas-blog-and-lessons.md)). **The service is gone. The source survives. Over 99% of openly seeded, non-embargoed torrents survived elsewhere, while centralized accounts, donation wallets, and embargoed files vanished.**

## The most useful failure case

[The unofficial monitor](https://annas-archive.info/) showed .gl, .gd and .pk up at 100% in the page I saw. I opened [the .gl homepage](https://annas-archive.gl/), [the .gd homepage](https://annas-archive.gd/) and [the .pk homepage](https://annas-archive.pk/). All three served a farewell instead of a search form. The monitor disclaims affiliation and accepts submissions. An uptime badge answered the wrong question for a reader.

Test our own sources with four separate questions. Did a host answer? Did it return a specific signed build or catalogue? Can the client search a known record? Is an authorized provider still offering this edition? A successful answer to one implies none of the others.

## What we know

* [The December 23 revision of Wikipedia](https://en.wikipedia.org/w/index.php?title=Anna%27s_Archive&oldid=1392957934) dates the service from November 2022 to December 16, 2026. Its value was one search over disparate collections including Z-Library, LibGen and Sci-Hub. The site also did its own preservation and indexing. A successor to discovery would cover only part of that mission.
* The [team's notice](https://annas-archive.gl/) reports loss of server and data access, describes enforcement as an apparent cause, says most data had outside backups with volunteers and a few firms, and reports loss of access to most donations. It leaves a public key for future statements and asks others to use a distinct name. The notice identifies neither an enforcing party nor a full backup inventory. No claim here that a particular lawsuit caused the outage or that the original operators will never return. [Contemporaneous reporting](https://www.engadget.com/2348992/shadow-library-search-engine-annas-archive-goes-offline-after-an-apparent-enforcement-action/) corroborates the shutdown.
* There is a reason to be fussy about provenance. [TorrentFreak reported](https://torrentfreak.com/hijacked-wikipedia-accounts-push-fake-annas-archive-on-dozens-of-pages/) compromised Wikipedia accounts directing readers to an imitation selling memberships. A familiar skin or domain is weak evidence of continuity. I did not authenticate any new operator or independently establish the team's signing key.

| Layer | Evidence left behind | Important gap |
|---|---|---|
| Domains and navigation | Three notices and the historical source tree | No working official search surfaced in these checks |
| Catalogue | Sample rows in Git. [Swarmholler](https://github.com/emberian/swarmholler) reports importing exported data and other catalogues into local SQLite. Its initial starter build reportedly held 11.86 million records in 1.71 GiB. | A subset with overlaps. No verified final count of unique editions, last complete snapshot or fresh updates. |
| Files | Independent copies per the team. [ATor](https://github.com/Project-ELYX/ATor) aggregates observations about availability. | Seeing a peer does not verify a complete readable copy. Seeing none does not rule out a cold backup. No content or peer network was sampled here. |
| Accounts, lists, reports and comments | Templates and database code reveal how they worked. | No verified restoration or migration path for personal data or memberships. Never solicit legacy credentials. |

[December 22 reporting on both projects](https://www.tomshardware.com/software/applications/new-open-source-tool-revives-searching-the-shuttered-annas-archive-swarmholler-packs-11-86-million-records-into-1-71-gib-draws-ai-coding-scrutiny) is a dated observation. Swarmholler already does offline search across sources. ATor addresses preservation coordination. Neither project's numbers are our measurements. A faster search box alone is a poor reason to start a third project.

## What is in the December 16 ZIP?

I inspected the supplied archive as data, outside this repository. Its root is a bare Git repository. The archive was read in full during extraction, its SHA-256 matches [a separately posted checksum](https://news.ycombinator.com/item?id=50924202) (search the page for `51774d46`), and the main ref has 10,745 reachable commits. That corroborates the copy, without proving a signed release or exact production deployment.

```text
annas-archive-repo-2026-12-16.zip     1,078,660,931 bytes
SHA-256   51774d4690a9db457196624faccb4ec067d9f473e5c27e16e944fa906ab2886e
main      cf008714853ae4825004fb525271fa744a87b847
committed 2026-12-15 00:00 UTC
```

The root LICENSE says CC0 1.0. Treat separately sourced databases, book files, art, names and third-party material independently. The 38 plain JSONL files under `aacid_small` total 16,991,807 bytes. Its README describes hand-selected examples, including altered records. Compressed equivalents are not extra coverage. Nothing from this ZIP was copied into the project or executed.

The root README lines 9–13 and 100–122 distinguish a small development instance from production. The latter recommends 256 GB RAM, 4 TB disk and a fast 32-core CPU. Main search needs Elasticsearch and the persistent MariaDB store. The auxiliary index serves journals, lending and metadata. Further features need read-only tables and indexed AAC data. Replicas shared a persistent store. The import README describes deriving search indexes separately from inputs. **Cloning this repo recovers software, not the live system.** The author's sizing is for that design, not a desktop requirement.

## What the UI actually did

[Historical homepage screenshot, January 2025](https://commons.wikimedia.org/wiki/File:Annasarchivehome_1.15.25.png). The map below is from the later December tree, with illustrative labels. It is not a screenshot of the final production instance. The search template itself last changed on November 12, 2026 in this tree.

```text
Anna’s Archive                                      Theme   Language
Navigation                              Search…            Account
─────────────────────────────────────────────────────────────────────
Search all collections                        Volunteer
[ title, author or identifier ] [ Search ]    Community notice
Look up a paper by DOI                        Blog
[ 10.…                         ] [ Open ]       dated entries
Datasets and preservation                       …
Availability by number of seeders
```

The home template uses two columns on large screens, pale backgrounds, white panels, blue actions, a yellow preservation panel and stacked sections on smaller screens. The results page is more interesting than the homepage.

```text
Order by         [ query                                  ] [ Search ]
Field rules      Downloads    Journals    Digital lending    Metadata
Content          ────────────────────────────────────────────────────
Format           Cover   Title and author
Access                   Edition, language, file information, source
Source           Cover   Another result
Language                 …
Display
```

| Evidence at the commit above | Interaction worth studying |
|---|---|
| `allthethings/templates/layouts/index.html` lines 332–355, 640–702 | Masthead, theme, language, navigation, persistent search and account entry |
| `allthethings/page/templates/page/home.html` lines 7–60, 75–119 | Global query and DOI shortcut first. Separate contribution and blog column. |
| `allthethings/page/templates/page/search.html` lines 53–113, 141–208, 222–289 | Sidebar becomes a mobile overlay. Include **or exclude** facets. List, compact list and table density. Four distinct indexes. Results can be incomplete on timeout. |
| `allthethings/page/templates/page/aarecord.html` lines 74–89, 148–165, 215–251, 309–410 | Bibliographic header, expandable identifiers. Primary tab depends on the record. MD5 records add discussion, lists and statistics. Fast, slow and external options differ. Technical details remain inspectable. |

Keep the dense comparison view, negative filters, source trail, lending distinction and record-specific reports. A single search field can recognize a DOI. Move the primary unit up from a file to an edition, with a way back down to each unmerged record. Show what was actually searched and let people keep making sense of the results when access fails. Anna already had social features. The advance would be **portable, attributable corrections across catalogues**.
