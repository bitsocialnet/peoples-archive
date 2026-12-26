# People’s Archive

**Search many libraries. Keep the catalogue.**

A desktop library browser for finding the right edition across independent catalogues. Keep searching offline after a site goes away. Use Bitsocial to follow people who know a collection well and to share corrections that help the next reader.

Independent research begun December 26, 2026. No affiliation with Anna’s Archive. The project name is `peoplesarchive.bso`. No public release, gateway, service or hosting is configured here.

## Try it locally

Open [the small offline study](study/index.html). On the original Mac, open `local/peoples-archive.html` for the larger 79,823-record Gutenberg sample plus three hand-curated Wikisource references. The large generated copy stays outside Git. No server, wallet, account or setup is needed to search.

Compare the first and revised editions of *Frankenstein*. Save one and make a note. Filter by Wikisource to see the third, metadata-only lead. This is a working UI experiment. The PKC signature and SQLite recovery tests are separate from it. Live syncing and automatic edition matching remain open.

## Why this project?

Anna's Archive made many collections feel like one search engine. When its servers disappeared, even domains that were still reachable stopped being useful for search. The opportunity is to let people keep the index, replace its editors and take their corrections with them. A collection of links to live search services alone would recreate the dependency.

[Swarmholler](https://github.com/emberian/swarmholler) already tackles offline catalogue search. Our reason to exist would be **independently published collections that people can reconcile and improve together**. An edition comparison should work on day one. A well-sourced correction should be reusable by a second group on day two.

The project can avoid custody of books. The reader stores metadata. Libraries supply access. Independent publishers or readers must retain catalogue copies. Neither software nor signatures can promise eternal availability. Rights in datasets, recommendations and access links still need review.

## Research

- [What Zhicang already does after the founder disappears](research/zhicang.md)
- [Which projects can already keep a library running?](research/competition.md)
- [What disappeared, what survived and how the old interface worked](research/annas-archive.md)
- [The reader experience, Bitsocial architecture, failure cases and rights decisions](research/design.md)
- [Measured offline search, signed corrections and SQLite rollback](research/experiment.md)
- [Name, .bso registration and desktop distribution](research/name-and-distribution.md)
- [A separate proposal for community mirrors on the Bitsocial Projects page](research/mirrors.md)

## The next decision

Run a small pilot with people who actually compare translations, volumes or editions. Start with one course reading list, such as Italian classics in translation. Choose 20 ambiguous references with known answers. Measure time to choose the correct edition and wrong-edition rate against ordinary catalogue search. Include a few records with missing or conflicting evidence where the right answer is “uncertain”.

Before investing in a native installer or buying names, demonstrate three things.

1. Two independent curators can publish overlapping sources. One can correct an edition and another can adopt the correction without giving up editorial control. No single global ID issuer or hub is required.
2. With the original site, default node and first curator offline, an installed reader can still search. A clean machine can import a retained package, verify it against a known key and recover the same citations. A corrupt update cannot erase yesterday's index.
3. Readers choose the right edition more often or in less time, and at least one independent curator wants to keep maintaining the collection. If the main demand is simply offline keyword search, prefer a portable correction format or integration with existing search tools over another full client.
