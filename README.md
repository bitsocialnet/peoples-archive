# People’s Archive

**Can you still find the right edition after the people running the library disappear?**

In three local trials, a Mac and a fresh Linux virtual machine recovered a catalogue from a surviving peer. The original publishers and their Bitsocial communities were gone. A new curator added the 1831 *Frankenstein* alongside the 1818 edition under a new key. Readers could refuse that update, keep searching, then accept it and open both texts.

[Results and limitations](research/handoff.md) · [Trial transcript](handoff/example/session.txt) · [Reproduction guide](handoff/README.md)

This is a research repository. The name is `peoplesarchive.bso`. There is no public service, deployment or affiliation with Anna’s Archive. The trial used one physical Mac, scripted trust choices, private peers and three complete Gutenberg texts held outside Git. A reader needs a surviving copy and a way to find it.

## Try it locally

**Replay the handoff.** On the original Mac run the following from the repository root. The first command checks the preserved signatures and reader choice offline. The second runs the same editorial handoff with ordinary signed Git bundles, using temporary keys. See the [guide](handoff/README.md) for a clean checkout.

```sh
local/lab-env/bin/python -B handoff/check_example.py --books local/readers-sources
python3 -IB handoff/git_control.py
```

**Try the separate search study.** Open [study/index.html](study/index.html) in a browser. On the original Mac, `local/peoples-archive.html` includes 79,823 Gutenberg records plus three Wikisource references. Compare the two editions, save one and make a note. Filter by Wikisource for an 1823 lead. This offline UI has its own sample data. It does not import the signed history.

## Should this become an app?

**Hold off.** Zhicang demonstrated succession and delivered recommendations for unfamiliar curators through its own signed discussion feed. Git handled signed history. Existing clients searched the recovered records. The remaining opportunity is helping readers judge conflicting recommendations and reuse the evidence across libraries. An independent operator must be able to repeat the recovery and keep contributing without the original team. A successful local test cannot establish that.

## Research

- [What disappeared, what survived and how Anna’s Archive looked](research/annas-archive.md)
- [The Last Shelf, Many Copies, Alexandria, Swarmholler and other projects](research/competition.md)
- [What Zhicang can already do after the founder disappears](research/zhicang.md)
- [Which parts of recovery worked across Bitsocial, BitTorrent, IPFS and existing readers](research/handoff.md)
- [Measured offline search, signed corrections and SQLite rollback](research/experiment.md)
- [Proposed architecture, failure cases and rights decisions](research/design.md)
- [Name, .bso registration and desktop distribution](research/name-and-distribution.md)
- [A separate proposal for community mirrors on the Bitsocial Projects page](research/mirrors.md)
