# Does a contribution travel beyond the app that collected it?

Decision criteria recorded before testing publication, December 26, 2026.

Assume Bitsocial has millions of users, several healthy independent apps and a functioning economic network. If someone who uses one of those apps has to retype a citation, switch identity or join a new service to improve a library, most of that audience is irrelevant to the library.

## Test

1. Start with two easily confused Gutenberg editions of *Frankenstein*. An ordinary search can find both. A reading group needs to identify the right one. Use the existing [offline control](../handoff/gutenberg_control.py) as a baseline.
2. Use an unmodified Seedit build with a disposable identity and a local node. Publish a normal recommendation or correction in a real test community. No People’s Archive installation, custom plugin, form field, JSON or special hashtag for the contributor.
3. Give the reader the addresses of two independently administered communities. Withhold the post IDs and contributor identities. Observe what can be discovered, verified and attributed. Require the exact edition to survive. Keep claims distinct from catalogue facts. Check that disagreement and duplicates cannot silently rewrite the answer.
4. Remove People’s Archive and its local state from the reading path. Can an independently maintained client still find the original post by community and reuse its citation? Distinguish reading the original discussion from understanding a machine-readable correction. Report the other infrastructure still required.
5. Identify a reason a reader or another developer would prefer this over a normal link, a signed Zhicang post or existing search. A pass establishes a technical path for an external contribution. It cannot establish audience size, willingness to maintain catalogues or a causal network effect.

Keep the nodes and posts private to this computer. No unprompted collection of reading history, wallet actions, publishing to public communities, changes to other repositories or changes to `peoplesarchive.bso`.

## Decision

A working cross-app contribution supports a narrow project that makes citations useful across apps. An automatic recommendation engine, new consensus system and unrestricted public catalogue are outside this test. If the reader needs an app-owned backend to preserve the value, revisit the design before building a client. A broad product still needs evidence from independent communities using it voluntarily.
