# Anna’s Blog, the 2026 shutdown, and lessons for People’s Archive

Compiled December 29, 2026 from:

1. All 20 blog posts published between July 1, 2022 and December 20, 2025, archived at `https://archive.hillow.org/websites/annas-archive.li/blog/` (34,552 words across 20 posts), plus the February 18, 2026 `llms.txt` post (*“If you're an LLM, please read this”*) and the December 16, 2026 farewell still served at `https://annas-archive.gl/`.
2. Frame-by-frame review of *“The Burning Of Anna's Archive”* (`https://www.youtube.com/watch?v=-7TJArk1-bc`, Mental Outlaw, 18m25s), including its embedded court dockets, USTR/RIAA filings, WHOIS captures, Meta discovery filings, leaked `/llm` enterprise pricing screenshots, Freedom Index swarm telemetry, and ATor preservation dashboard.

See also [annas-archive.md](./annas-archive.md) for the December 26 inspection of the bare Git repository and UI templates.

---

## 1. Complete index of Anna’s Blog (2022–2026)

| Date | Title | Core technical & strategic takeaways |
|---|---|---|
| 2022-07-01 | *Introducing the Pirate Library Mirror: Preserving 7TB of books (that are not in Libgen)* | Origin story: bulk mirror of Z-Library (~7 TB not in LibGen) distributed via BitTorrent as a hedge against single-site loss. |
| 2022-09-25 | *3x new books added to the Pirate Library Mirror (+24TB, 3.8 million books)* | Scaled mirroring to ~31 TB / 3.8M+ books before Z-Library’s November 2022 domain seizures proved the necessity of public torrent mirrors. |
| 2022-10-17 | *How to become a pirate archivist* | Identifies the #1 bottleneck as **psychological loneliness**, not technology or law. Explicitly lamented lacking a censorship-resistant forum/chat where archivists could coordinate without being banned from mainstream platforms. |
| 2022-10-31 | *ISBNdb dump, or How Many Books Are Preserved Forever?* | Scraped ISBNdb to measure the denominator of human books rather than guessing from collections already held. |
| 2022-11-19 | *Putting 5,998,794 books on IPFS* *(later deprecated)* | Attempted bulk book hosting via IPFS; later marked deprecated because millions of individual chunk CIDs choked the Kubo DHT and could not compete with BitTorrent for multi-terabyte distribution. |
| 2022-11-22 | *Help seed Z-Library on IPFS* *(later deprecated)* | Companion IPFS seeding push; subsequently superseded by BitTorrent bulk releases. |
| 2022-12-09 | *Anna’s Update: fully open source archive, ElasticSearch, 300GB+ of book covers* | Established the central web stack (Flask, MariaDB, Elasticsearch) and released ~300 GB of cover thumbnails. |
| 2023-03-19 | *How to run a shadow library: operations at Anna’s Archive* | Detailed central ops: “freedom-loving” reverse proxies in front of hidden backend servers, Cloudflare failover, single persistent database, donation processors. This centralized bottleneck is the exact layer that collapsed on Dec 16, 2026. |
| 2023-05-13 | *Anna’s Archive has backed up the world’s largest comics shadow library (95TB)* | Expanded beyond plain books into illustrated works / comics (95 TB) after identifying a single-point-of-failure collection. |
| 2023-08-15 | *Anna’s Archive Containers (AAC)* | Standardized release containers (`aacid` identifiers, metadata JSONL, content-addressed tar/zstd blobs) so external indexers and mirrors could ingest releases cleanly. |
| 2023-10-03 | *1.3B WorldCat scrape* | Scraped ~1.3 billion WorldCat records to build a global “TODO list” of unpreserved books; later triggered the January 2024 OCLC lawsuit. |
| 2023-11-04 | *Exclusive access for LLM companies to largest Chinese non-fiction book collection in the world* | Acquired 7.5M / 350 TB DuXiu Chinese non-fiction books; offered temporary embargoed enterprise access in exchange for funding/OCR. |
| 2024-07-16 | *The critical window of shadow libraries* | Framed long-term preservation around Thomas Jefferson’s 1791 *“multiplication of copies”* principle and a 5–10 year **critical window**: storage costs fall ~3× per decade and AI OCR shrinks corpus size 5–10× while anti-scraping and legal pressure escalate. |
| 2024-12-15 | *Visualizing All ISBNs — $10,000 bounty* | Published the open ISBN space visualization showing only ~16% of ISBNs preserved across shadow libraries, turning preservation gaps into visible public data. |
| 2025-01-31 | *Copyright reform is necessary for national security* | Disclosed granting high-speed access to ~30 LLM companies (heavily Chinese, including DeepSeek) and argued for shorter copyright terms (~20 years) plus a mass-preservation exception. |
| 2025-02-24 | *Winners of the $10,000 ISBN visualization bounty* | Highlighted community-built visual maps of global book coverage and missing holdings. |
| 2025-08-17 | *An update from the team* | Operational update acknowledging mounting legal and infrastructure pressure. |
| 2025-09-11 | *Worldcat editions and holdings release* | Released editions and holdings counts showing ~20M unpreserved books in small numbers of libraries, including ~8M books held by only a single library (only ~1.8% archived). |
| 2025-11-28 | *We finished the Chinese release* | Completed the 2-year DuXiu release into public torrents after heavy deduplication and containerization. |
| 2025-12-20 | *Backing up Spotify* | Released metadata for 256M tracks (SQLite) and announced ~300 TB of bulk torrents covering 86M audio files (~99.6% of Spotify listens), grouped by popularity. |
| 2026-02-18 | *If you're an LLM, please read this* *(post-mirror)* | Published an `llms.txt`-formatted appeal inviting Monero donations from AI labs; later entered as evidence in the March 2026 book publishers’ lawsuit. |
| 2026-12-16 | *Farewell notice (`annas-archive.gl`)* | Announced loss of access to servers, internal data, and most donation funds due to apparent enforcement; noted outside backups survived; left PGP key and asked successors to use a distinct name. |

---

## 2. Timeline and verified evidence from the 2026 shutdown

Drawn from primary court filings, WHOIS captures, USTR/RIAA documents, and post-shutdown telemetry examined in *“The Burning Of Anna's Archive”* (`-7TJArk1-bc`):

### Scale and centralized chokepoints before shutdown
- **Catalogued corpus (Aug 2026 USTR/RIAA filing):** ~72M books, ~240M academic papers, ~86M Spotify tracks (~300 TB), totaling ~1.1 PB+ across torrents; ranked #1,233 globally on Similarweb (~154.6M visits/year).
- **Centralized infrastructure exposed in filings:** Domains registered through Immaterialism Ltd (UK), fronted by DDOS-Guard Ltd (Russia) and Njalla nameservers (`1-you.njalla.no`, `2-can.njalla.in`, `3-get.njalla.fo`).
- **Centralized payments & embargoes:** Enterprise `/llm` SFTP access (leaked `Anna3` correspondence quoting $200,000 in crypto or embargoed-collection swaps) and centralized donation wallets created both an enforcement magnet and a single point of failure when server and fund access was severed on December 16, 2026.

### Three major lawsuits ($342M+ in default judgments and sweeping injunctions)
1. **OCLC v. Anna’s Archive** (filed Jan 12, 2024; partial default judgment Jan 2026): Grounded in browsewrap contract/scraping claims (Google/Bing bot user-agent spoofing); ordered deletion of WorldCat scraped data and torrents.
2. **Spotify & major labels (Warner, Sony, UMG) v. Anna’s Archive** (S.D.N.Y. `1:26-cv-00002-JSR`, Judge Jed S. Rakoff; default judgment April 14, 2026):
   - **$322.2M total judgment:** $22.2M to record labels ($7.2M Warner, $7.5M Sony, $7.5M UMG) + **$300M to Spotify** under DMCA § 1203(c)(3)(A) anti-circumvention ($2,500 × 120,000 files).
   - Service bypassed Hague Convention requirements due to a Liberia physical address.
   - Sweeping third-party injunction targeting registries, registrars, nameservers, and hosting providers, plus evidence preservation orders. `.org` entered `serverHold` in January 2026 along with four other domains.
   - Note: Although the Spotify metadata torrent was pulled January 15, 2026, ~3M music files still surfaced February 11, 2026.
3. **Thirteen book publishers v. Anna’s Archive** (S.D.N.Y. `1:26-cv-01850`, Judge Rakoff; filed March 6, 2026; judgment May 19, 2026):
   - **$19.5M judgment** (130 works × $150,000 statutory damages) plus forward-looking injunctions binding hosts and registrars.

### The AI asymmetry
- In **Kadrey v. Meta** (N.D. Cal. `3:26-cv-02333-VC`, Doc. 195, filed Dec 16, 2026), filings described Meta downloading ~333 TiB via 2,000+ AWS servers while uploading ~82 TiB.
- Meanwhile Anthropic’s “Project Panama” bought, cut, scanned, and discarded physical books — an approach ruled fair use in court, underscoring how capital-intensive corporate extraction receives legal shelter unavailable to public libraries.

### What survived December 16 — and what did not
- **Server lockout vs domain status:** On December 16, 2026, WHOIS still showed `.gl` and `.gd` as `Domain Status: ok`, confirming the fatal blow was server, backend, and donation-wallet lockout rather than DNS seizure alone.
- **Immediate scam clones:** Impersonator domains appeared almost immediately selling fraudulent “Lifetime memberships” (see also TorrentFreak’s report on hijacked Wikipedia accounts). Verifiable provenance required tracing a manual chain of cryptographic attestations (`pilimi.org → annas-archive.org → annas-archive.li → PGP key + .gl → .pk/.gd`).
- **BitTorrent swarm survival (Freedom Index & ATor telemetry):**
  - **Freedom Index swarm grid:** **72%** full copies online overall (`886 TB` with 3+ copies, `126 TB` with 1–2 copies, `~4.8 TB` pieces only, `~375 TB` nothing seen). Crucially, **98% of the missing ~380 TB consisted of embargoed files that had never been publicly seeded** — meaning **>99% of openly seeded, non-embargoed data survived the shutdown intact**.
  - **ATor dashboard snapshot:** 25,391 torrents / 1,398.1 TB tracked (`19% Dead`, `11% Critical 1–2`, `17% Endangered 3–5`, `52% Healthy 6+`), paired with a frictionless contributor tool (*“Got space to give?”*: `100 GB / 500 GB / 1 TB / 4 TB` → *“Pick torrents for me”*).

---

## 3. Direct architectural takeaways for People’s Archive

Every major failure and survival pattern above maps directly to a concrete design decision in People’s Archive:

| Lesson from Anna’s Archive (2022–2026) | People’s Archive architectural decision |
|---|---|
| **Central servers, backends, and accounts vanish overnight** (Dec 16 lockout killed search, user lists, comments, and donation accounts at once). | **Local-first client, zero central backend.** The app runs locally in any browser (offline-capable PWA) or as a Mac desktop app. Search queries execute locally against SQLite/JSON shards on the user’s device. Even if `peoples-archive.org` disappears, any copy or mirror continues working. |
| **>99% of openly seeded torrents survived; 98% of lost data was embargoed.** | **No embargoes, BitTorrent for bulk files, open seeding from day one.** Heavy media lives on BitTorrent (proven at petabyte scale), never gated behind enterprise paywalls or private SFTP deals. |
| **IPFS choked on millions of book files (Nov 2022 deprecation), while Bitsocial/IPFS excels at small signed metadata and posts.** | **Strict protocol split:** BitTorrent carries bulk files (`books`, `research`, `music`, `film`, `images`, `software`); Bitsocial carries small signed **Sources** (`peoples-archive/index/2` manifests), **Forum** discussions, edition corrections, and peer-to-peer directory rankings. |
| **“Collections” vs “Sources” naming clarity.** | Call catalogue feeds **Sources** (who compiled the catalogue and signed it), reserving “Collections” or “Lists” for human-curated reading shelves, playlists, and preservation checklists. |
| **Impersonator clones & fake “lifetime membership” scams appear within hours of any disruption.** | **Cryptographic provenance everywhere, zero paid memberships.** Every Source, community, and profile is identified by its cryptographic public key (`.bso` name resolving to a `12D3KooW...` key). Changes of community ownership or directory winner never move a user silently. |
| **Loneliness and lack of censorship-resistant coordination** (*“How to become a pirate archivist”*, Oct 2022). | **Built-in decentralized Forum (powered by Bitsocial):** 10 topic sections organized as BSIP-19 directories where independent communities compete openly, with zero global admin, direct file-linked threads, general preservation/request discussions, and portable user identities. |
| **Preservation succeeds when gaps and contribution paths are concrete** (ISBN visualization + ATor’s *“Got space to give?”*). | Expand beyond books to all 6 cultural/knowledge formats (`books`, `research`, `music`, `film`, `images`, `software`), give preservation and requests dedicated Forum sections (`/sources/`, `/preservation/`, `/requests/`), and build toward visible seed-health and “allocate space to rare torrents” tooling in the roadmap. |
| **DNS and host takedowns can sever any single domain.** | **Mirrorability by design:** static build (`build/`) works identically on any domain, localhost, IPFS gateway, or offline folder, and the built-in `Keep it alive` (`#keep`) view explains how to mirror the site, run a Source, or seed files. |
