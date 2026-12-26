# Control experiment before building a new client

December 26, 2026. **Zhicang already supports continuity of catalogue commitments without a founder.** Run the [control](../handoff/zhicang.py) against [version 1.4.1 at b0c671e](https://github.com/txmu/zhicang/tree/b0c671e5a7005cedfce1f3c7ffb97501bc52368c). The starting point is much stronger than a reading of its feature list suggested.

## Reproduction

The first two setup commands after creating the virtual environment may download public Python wheels and checksum-pinned source archives. They write into the ignored `local/` directory. The checks themselves run locally. Python 3.12.16 on arm64 macOS was used.

```sh
uv --cache-dir local/uv-cache venv --python 3.12 local/lab-env
uv --cache-dir local/uv-cache pip install --only-binary=:all: --python local/lab-env/bin/python -r handoff/requirements.txt
local/lab-env/bin/python -IB handoff/prepare.py
local/lab-env/bin/python -IB handoff/zhicang.py
```

I first ran five upstream cases from [test_v12.py](https://github.com/txmu/zhicang/blob/b0c671e5a7005cedfce1f3c7ffb97501bc52368c/test_v12.py) in its source directory. Governance and key rotation, cross-installation chain synchronization, both erasure tests and instance migration all passed. I then exercised public APIs in the pinned source with tiny trial data instead of starting servers. The first OPDS fixture omitted the required `total_tb` field. Supplying it fixed the fixture. The upstream code was unchanged.

| Setup | Observed after losing the first directory and founder key |
|---|---|
| Two stewards, two approvals required | Restored the catalogue and opened the original test file. A new commitment needed another approval. Exact error was `multi-validator quorum requires 2 commits, got 1`. |
| Three stewards, two approvals required | Same recovery. The two remaining keys signed a second catalogue. A fresh data directory imported height 2 and FTS found both rows. An unappointed proposer was rejected in both federations as intended. |
| Standalone defaults | A second installation imported the first block and signed a continuation with its own instance key. A third imported the history and verified the supplied snapshot. This is possible without a prearranged federation. |

The control simulates keys on a single Mac. In the two federations the test supplied a public genesis separately, kept a snapshot, exported blocks and retained a book migration ZIP. Restoring those three pieces was a manual composition. Recreating the revision 2 snapshot from the fixture tests commitment verification, not retrieval. The history contains a digest of a snapshot. The books must travel separately. The [migration ZIP](https://github.com/txmu/zhicang/blob/b0c671e5a7005cedfce1f3c7ffb97501bc52368c/migrator.py#L435-L533) is a private instance backup. Never share a real user's archive as a public library.

## Where the handoff stopped

1. **Transport identity.** For the exact same synthetic revision 2 bytes, [native anchoring](https://github.com/txmu/zhicang/blob/b0c671e5a7005cedfce1f3c7ffb97501bc52368c/chain_node.py#L639-L657) wrote `58bd5f185afb61b86234acbf962f25c45ee90948`. [The mesh ticket](https://github.com/txmu/zhicang/blob/b0c671e5a7005cedfce1f3c7ffb97501bc52368c/mesh.py#L26-L29) produced `6f394fa8683e30fe7d47bdb6ca739d3419a5a055`. The two sides agreed on SHA-256. One path uses the raw JSON digest for the v1 torrent identifier. The other computes the identifier from the torrent info dictionary as specified in [BEP 3](https://www.bittorrent.org/beps/bep_0003.html). These values identify different things. No live swarm was contacted. The separate [mesh publishing path](https://github.com/txmu/zhicang/blob/b0c671e5a7005cedfce1f3c7ffb97501bc52368c/mesh.py#L78-L89) uses its own ticket. This finding applies to the junction of the two paths.
2. **Discovery.** After native standalone bootstrap and two successful imports, a default [mesh lookup](https://github.com/txmu/zhicang/blob/b0c671e5a7005cedfce1f3c7ffb97501bc52368c/mesh.py#L35-L55) required a separate `genesis.json`. Operators can configure publishers. This was an observation about the tested defaults.
3. **Book identity.** The [OPDS output](https://github.com/txmu/zhicang/blob/b0c671e5a7005cedfce1f3c7ffb97501bc52368c/preservation.py#L282-L301) for two entries contained two pack descriptions and zero acquisition links. Its [FTS module](https://github.com/txmu/zhicang/blob/b0c671e5a7005cedfce1f3c7ffb97501bc52368c/swarmholler.py#L29-L107) indexes swarm health rows. The [other Swarmholler](https://github.com/emberian/swarmholler/blob/a0fd31ef9ee5357df8ebf9f240651c63983aa87c/build.py#L19-L39) searches books and authors. An identical label does not guarantee database compatibility.

**Decision.** A new consensus system would duplicate work. Test an independently verifiable route from a reader's retained checkpoint through a separately chosen curator to a precise edition in ordinary clients. A [Git bundle](https://git-scm.com/docs/git-bundle) plus signed history can also preserve and fork records. The additional value of a Bitsocial experiment must be reuse of an existing reader identity and its decisions across software. The [comparison](competition.md) separates the other documentary checks from this execution. We did not run every competitor or establish that a custom installation could never accomplish the same thing.

**Follow-up.** The [full trial](handoff.md) subsequently used Zhicang’s existing OPDS parser and Library API to reopen the two real editions. Our adapter supplied the missing link between those operations. The independent Git control passed too.

## Can an existing contact introduce a new publisher?

**Yes.** In a separate [referral experiment](../handoff/referral.py), four Zhicang installations pinned different combinations of two Netnews nodes before either new catalogue key existed. Both nodes used [ordinary articles](https://github.com/txmu/zhicang/blob/b0c671e5a7005cedfce1f3c7ffb97501bc52368c/reader_hub.py#L1163-L1192) in `zhicang.library`. Both recommended a continuation of the same checkpoint. The two new curators described the same 1831 work with different titles. Each small signed history fit in a single article body.

The two publishers’ temporary stores disappeared before delivery. A courier supplied both public event envelopes in reverse order through Zhicang’s [signed import](https://github.com/txmu/zhicang/blob/b0c671e5a7005cedfce1f3c7ffb97501bc52368c/reader_hub.py#L1280-L1364). We reopened the readers’ libraries before inspecting the proposals. Neither a successor address nor the original editor’s private key was an input to the selection step.

| Previously pinned nodes | Native Zhicang result | Reader decision in our code |
|---|---|---|
| Only the first or only the second | Accepted the pinned node’s event, rejected the other and ignored a duplicate | Each reader recovered a different proposed key. A signed recommendation alone did not authorize the update. Each import succeeded after simulated consent. |
| Both | Accepted both articles | Reported a conflict. No automatic selection. |
| Neither | Rejected both senders | No proposal. |

This tests previously known **nodes**, whose signing identity can differ from the displayed sender. Zhicang transported and authenticated the posts. Our experiment supplied the recommendation convention, PKC verifier and editorial policy. The [native event importer](https://github.com/txmu/zhicang/blob/b0c671e5a7005cedfce1f3c7ffb97501bc52368c/native/ziokt/content_fabric.py#L678-L722) limits article bodies to [8,192 encoded bytes](https://github.com/txmu/zhicang/blob/b0c671e5a7005cedfce1f3c7ffb97501bc52368c/native/ziokt/content_fabric.py#L39-L42) in this path. Larger collections would need a separate retained object and a reference. There was no live HTTP sync, public directory or test with strangers. This reduces the case for building another social service.
