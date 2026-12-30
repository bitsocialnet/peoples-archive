# Sources: the plan to launch

How people will make, share, find and judge sources, what is built, and what is left. Written on December 30, 2026 so that anyone can continue the work without the conversation behind it. Update it in the change that finishes or reshapes a step. The [roadmap](../roadmap.md) covers everything else.

## Goal

Tom's goal, before the app is announced: anyone can create, add, find and share sources easily. New ones show up as they are shared, good ones rise through votes, and the Forum holds bad ones to account. The app and the sources hold no files. A source lists torrents, and the torrents hold the files.

## How it works

- A **source** is a signed list of files and their torrents. In the code it is also called a list, collection or indexer.
- A **source is not a community.** A community is a place where people share sources, so one community can hold many.
- Sharing one publishes a normal Bitsocial post in a community. This needs a name or a key, and never a pass.
- A **community** appears in a Forum section once a Curator Pass holder votes for it. One vote is enough to be listed, and votes expire after about 30 days. A vote is also how a community is submitted.
- Without a pass vote, a community can still be opened by its address or a link. The app has no search over all communities.

| Vote | Who can cast it | What it ranks | State |
| --- | --- | --- | --- |
| Source vote | Anyone with a name, if the community accepts it | Sources, in a community and in **Discover** | Built |
| Curator Pass vote | Pass holders | Communities in a Forum section | Built. Waits for the pass contract |

## Status

| Step | State |
| --- | --- |
| 1. New sources notice | Built |
| 2. Votes on sources | Built |
| 3. Discussion under each source | Built |
| 4. Discover page | Built |
| 5. Magnet links in **Add a source** | Built |
| 6. RSS feeds in **Add a source**, and **How it works** | Built |
| 7. First public community, and launch | Waits on Tom |

Check `git log` and open pull requests before starting. Work may have moved on since this was written.

## 1. New sources notice

**Sources → New in your communities** shows sources that others shared in communities the reader follows, with **Add** and **Hide**. The code is in `indexers/news.ts`, connected in `indexers/lists.ts` and shown by `Fresh` in `src/components/sources.tsx`.

- "Follows" means the reader joined the community or has a source from it.
- It checks at start, every three hours, and when Sources opens more than five minutes after the last look. The app has to be open.
- It remembers which sources were seen, not their dates. A post that waited for a moderator therefore still counts as new.
- **It never adds a source by itself.** Otherwise a spammer could put files in everyone's search.
- It misses communities the reader doesn't follow, including ones that enter an added section later. Discover covers those.

Tests: `indexers/news.test.ts`, and `tests/indexers.py` for both apps on a private network.

## 2. Votes on sources

Every shared source has an arrow with a number. Pressing it votes, and pressing it again takes the vote back.

- **Upvotes only.** Bad sources stay low because few people vote for them.
- **Votes survive an update.** Sharing a source again under the same name and key edits its post, so the address, votes and comments stay. `newest()` and `check()` in `indexers/following.ts` compare when a post was last changed. The first date is kept for sorting, so nobody can edit a source to make it look new. The command-line tool does the same.
- A vote uses the same steps as a message, so it can bring up the community's question. The first one asks for a name.
- The reader's own votes are kept on the device (`talk/talk.ts`). A new vote counts at once, for up to ten minutes, until the community's own number includes it.
- A community can turn votes off. Then the app shows no arrow.

Limits: a community's owner publishes its vote counts and could fake them, and one person can vote with several names unless the community's questions prevent it. Curator Pass votes on communities are the check on dishonest owners.

## 3. Discussion under each source

**Discuss** opens the source's own page in the Forum, with its card and what people wrote. Reports from **Report a problem** go there too. A source appears among a community's discussions once somebody has written about it. Moderators can remove the source's post, and the apps then stop showing it.

`sourceIn` in `talk/messages.ts` opens the thread with the source's name and description, never its raw content.

## 4. Discover page

**Sources → Discover** (`#sources/discover`) shows **New** and **Top** sources from every community listed in the Forum sections, plus those the reader follows, with **Add**, votes and discussion. The code is in `indexers/shared.ts`, `discover()` in `indexers/lists.ts` and `src/components/shared.tsx`.

- It reads up to 24 communities, three at a time, and shows results as they arrive. It says how many didn't answer.
- From each community it keeps the 40 newest sources and the 20 with the most votes, in memory only.
- The same source in two communities is shown once.
- All ten shipped sections are empty (`directories/shipped.ts`), so Discover stays empty until there is a public community.

## 5. Magnet links

**Add a source** takes a magnet link. The app asks the people who share it for the torrent's file list, checks that against the link, and then shows the files.

- It only uses the app's own trackers, never the ones in the link. What it finds this way can also be downloaded later, and a link can't make the app contact an unknown server. The Mac app also uses the public BitTorrent network.
- It fails when nobody shares the torrent, or, in a browser, when nobody who does supports WebTorrent. The app says so and suggests the `.torrent` file.
- v2-only links are refused.

Tests: `indexers/source.test.ts`, `tests/web.ts` and `desktop/tests/public.py` with local peers. On December 30, 2026 the public magnet link for Big Buck Bunny was also read by the Mac app's worker in 2 seconds and by Chrome in 20.

## What was tested for steps 2 to 4

`tests/indexers.py` runs both apps against a real community on a private network: a vote and a comment from the web app, an update that keeps both, the Mac app showing them, sorting by date and by votes, taking a vote back, and the discussion in the Forum. Nothing was tested with a community on the public network, or with many communities or voters.

## 6. RSS feeds, and How it works

**Add a source** takes the RSS feed of a torrent site. The feed only names torrents, so the app opens each one to see which files are in it. The feed becomes a source of its own, on this device, and the app adds what is new when it starts, every three hours, and after **Check for new files**. The code is in `indexers/feed.ts`.

- Each torrent comes from the link in the feed, or, when the feed only gives an ID or a magnet link, from the people who share it. It must match the ID that the feed names.
- The app reads the first 200 items of a feed. The dialog shows what it has after 45 seconds, and the rest follows. Torrents that nobody answers for are tried again at the next look.
- Files stay in the source when the feed no longer names them.
- The link can hold a personal key. It stays on the device, shows only under the technical details, and is never in a shared or downloaded copy.
- Private torrents are left out, because only members of their site can get them. Feeds must use `https`.
- A shared copy doesn't follow the feed. Its author has to share it again.
- In a browser, most sites refuse to be read by a web page. The app then points to the Mac app. DistroWatch, FOSS Torrents and Academic Torrents all refuse.

**How it works** on the Sources page explains sources, communities, feeds and who can see what. It stays closed until somebody opens it.

While testing this, we found that the Mac app hardly ever found people without a tracker: it asked the public network before it had joined, and not again for 15 minutes. It now keeps asking, for file lists, downloads and sharing. Three public torrents that the old version could not find in 40 seconds took 3 to 6.

Tests: `indexers/feed.test.ts` and `tests/collections.ts` with a stand-in site. On December 30, 2026 the packaged Mac app also read two real feeds: DistroWatch (28 files in 1.4 seconds) and Academic Torrents, which only gives IDs (18 of 30 torrents, 420 files, in 45 seconds). Nothing from these feeds was downloaded.

## 7. What waits on Tom

- **A server for the first public community, not one of Forge's.** The plan is to ship that community in the app's own list (`directories/shipped.ts`), so that nobody has to wait for the pass. Suggested section: `/sources/`.
- **50 to 100 public-domain works to start with, seeded by us.** Keep proof of each one's status. A source is useless when nobody shares its files. Files under 256 MB also work in browsers.
- **A moderator, and legal advice** on the policy for communities we run or list. Holding no files lowers the risk but doesn't remove it.
- **Approval to put the website online and release the Mac app.**
- **The Curator Pass:** price, symbol, legal advice and deployment. Steps 1 to 6 and the first community don't need it.

## Rules for this work

- Never add a source, community or vote without the reader choosing it.
- No technical words on screen, unless somebody opens the details.
- Our own sources hold only works that may be shared.
- Ask Tom before anything public: pushes, merges, deployments, communities, profiles and posts.

## Checks

```bash
corepack yarn type-check
corepack yarn lint
corepack yarn knip
corepack yarn test
corepack yarn test:collections
corepack yarn test:offline
corepack yarn electron:build
corepack yarn test:talk
local/lab-env/bin/python -B tests/indexers.py
```

The last two need the Mac app from `electron:build`. The last one also needs the environment that [handoff/README.md](../handoff/README.md) sets up.
