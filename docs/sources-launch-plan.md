# Sources: the plan to launch

How people will make, share, find and judge sources, what is built, and what is left. Written on December 30, 2026 so that anyone can continue the work without the conversation behind it. Update it in the change that finishes or reshapes a step. The [roadmap](../roadmap.md) covers everything else.

## Goal

Tom's goal, before the app is announced: anyone can create, add, find and share sources easily. New ones show up as they are shared, good ones rise through votes, and the Forum holds bad ones to account. The app and the sources hold no files. A source lists torrents, and the torrents hold the files.

## How it works

- A **source** is a signed list of files and their torrents. In the code it is also called a list, collection or indexer.
- Sharing one publishes a normal Bitsocial post in a community. This needs a name or a key, and never a pass.
- A **community** appears in a Forum section once a Curator Pass holder votes for it. One vote is enough to be listed, and votes expire after about 30 days. A vote is also how a community is submitted.
- Without a pass vote, a community can still be opened by its address or a link. The app has no search over all communities.

| Vote | Who can cast it | What it ranks | State |
| --- | --- | --- | --- |
| Source vote | Anyone with a name, if the community accepts it | Sources in a community | Not built |
| Curator Pass vote | Pass holders | Communities in a Forum section | Built. Waits for the pass contract |

## Status

| Step | State |
| --- | --- |
| 1. New sources notice | Built on branch `feat/new-sources`, commit `bead78b` |
| 2. Votes on sources | Not built |
| 3. Discussion under each source | Not built |
| 4. Discover page | Not built. Needs 2 and 3 |
| 5. Magnet links in **Add a source** | Not built |
| 6. First public community, and launch | Waits on Tom |

Check `git log` and open pull requests before starting. Work may have moved on since this was written.

## 1. New sources notice

**Sources → New in your communities** shows sources that others shared in communities the reader follows, with **Add** and **Hide**. The code is in `indexers/news.ts`, connected in `indexers/lists.ts` and shown by `Fresh` in `src/components/sources.tsx`.

- "Follows" means the reader joined the community or has a source from it.
- It checks at start, every three hours, and when Sources opens more than five minutes after the last look. The app has to be open.
- It remembers which sources were seen, not their dates. A post that waited for a moderator therefore still counts as new.
- **It never adds a source by itself.** Otherwise a spammer could put files in everyone's search.
- It misses communities the reader doesn't follow, including ones that enter an added section later. Discover is meant to cover those.

Tests: `indexers/news.test.ts`, and `tests/indexers.py` for both apps on a private network.

## 2. Votes on sources

pkc-js already supports this: `createVote`, and `upvoteCount` on posts. The app uses neither yet.

- **Upvotes only.** Bad sources stay low because few people vote for them. This was proposed to Tom, who then said to build it.
- **Votes must survive an update.** Today an update is a new post, which starts again at zero votes and replies. `newest()` in `indexers/following.ts` keeps the latest post for each author and name.
- Suggested solution, not tested: update a source by editing its post with `createCommentEdit({ content })`, which keeps the post's address. Then `newest()` and `check()` must also notice changed content, not only a new address. Keep the first date for sorting, so that nobody can edit a source to make it look new. The command-line tool needs the same change.
- `Network.send()` in `indexers/network.ts` expects a comment's details in the answer. A vote's answer has to be handled separately.
- A vote may trigger the community's question, so it should use the same steps as a message (`Talk.send`).
- Remember the reader's own vote on the device.

Limits to state honestly: a community's owner publishes its vote counts and could fake them, and one person can vote with several names unless the community's questions prevent it. Curator Pass votes on communities are the check on dishonest owners.

## 3. Discussion under each source

People should be able to report bad files under the source itself, where others see it. Moderators can already remove a source's post.

- Today `community()` in `indexers/network.ts` skips posts that are sources, so their replies are dropped.
- Suggested solution: pass on the replies with an opening message that has the source's name and description, never its raw content. The Forum's existing thread page can then show it. List it among a community's discussions once it has a reply.

## 4. Discover page

**New** and **Top** sources from every community listed in the Forum sections, plus those the reader follows, with **Add**, votes and discussion.

- Suggested place: a second tab on the Sources page. The phone menu has no room for another entry.
- Read communities a few at a time, show results as they arrive, and skip those that don't answer.
- All ten shipped sections are empty (`directories/shipped.ts`), so Discover stays empty until there is a public community.

## 5. Magnet links

**Add a source** refuses magnet links and needs the `.torrent` file. Torrent users will expect them to work. The app first has to fetch the torrent's file list from other people, which can fail when nobody is sharing it. How to do that in each app has not been researched. Browsers only reach people whose program supports WebTorrent.

## 6. What waits on Tom

- **A server for the first public community, not one of Forge's.** The plan is to ship that community in the app's own list (`directories/shipped.ts`), so that nobody has to wait for the pass. Suggested section: `/sources/`.
- **50 to 100 public-domain works to start with, seeded by us.** Keep proof of each one's status. A source is useless when nobody shares its files. Files under 256 MB also work in browsers.
- **A moderator, and legal advice** on the policy for communities we run or list. Holding no files lowers the risk but doesn't remove it.
- **Approval to put the website online and release the Mac app.**
- **The Curator Pass:** price, symbol, legal advice and deployment. Steps 1 to 5 and the first community don't need it.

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
