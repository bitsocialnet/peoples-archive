# People’s Archive for macOS

## Acceptance test

A first-time reader should be able to find a particular edition and open the complete book after the original indexer has disappeared. The desktop app gets one Bitsocial community public key and access to a local PKC node. It starts without an indexer list, catalogue, torrent file, book, seeder address or previous search results.

1. Three separate publishers announce catalogues in a fourth party’s private Bitsocial community. Each publisher has its own signing key, IPFS storage and BitTorrent seed. Two publishers independently index the same 1831 printing of *Frankenstein*. One also lists the 1818 printing. A third lists a different work.
2. Stop the original publisher and its seed. Retire their storage. Only then create a fresh reader node, application profile and download directory.
3. Discover publishers via the real community, verify the signed announcements and retrieve surviving snapshots by CID. Search by title, author and edition. Show the sources and distinguish a lost catalogue from a missing book.
4. Select the 1831 printing from a survivor. Use BitTorrent for the book bytes. Check the full text against a separate, pre-existing Project Gutenberg digest. Confirm payload traffic at both ends.
5. Exercise the failure case when no seed remains. A search result alone is insufficient evidence of recoverability.

The experiment runs on one physical Mac with isolated processes. The discovery community, at least one independently retained index and at least one complete seed must survive. No public swarm, real account or website is involved. No book text belongs in Git.
