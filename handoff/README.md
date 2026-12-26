# Reproduce the curator handoff

Run commands in the repository root. Read the [findings and limitations](../research/handoff.md) first. None of the commands needs a wallet, a real user identity, a public forum or a running node. The setup commands can download dependencies and public fixtures. The experiment is local.

## Replay the preserved decision

On the original Mac the prepared environment and three complete Gutenberg texts are available.

```sh
local/lab-env/bin/python -B handoff/check_example.py
local/lab-env/bin/python -B handoff/check_example.py --books local/readers-sources
```

From a clean source export, the first check needs only Python with SQLite FTS5 and three dependencies. With [uv](https://docs.astral.sh/uv/) installed, run the following. After the first setup, add `--offline` before `run` to disallow downloads.

```sh
uv --cache-dir local/uv-cache run --python 3.12 --with base58==2.2.0 --with cbor2==6.3.0 --with cryptography==50.0.1 python -B handoff/check_example.py
```

The [example](example/) contains public records, a scripted reader decision, the signed catalogue bytes and a trial transcript. The verifier removes approval for the third curator, attempts to import the release, checks that only 1818 is searchable and then applies the reader’s decision. Both years should appear. With `--books`, it additionally checks each named file. An empty directory, a missing work or a substituted file must produce a nonzero exit even when the catalogue passes.

**Do not take a trust policy from an unknown bundle.** The example includes both in the same repository to reproduce one decision. A real reader needs to obtain that policy independently.

## Try ordinary Git first

Python 3, Git with SSH signing support and OpenSSH are sufficient. This creates temporary repositories and keys with no remotes. It deliberately omits PKC, IPFS and the project verifier.

```sh
python3 -IB handoff/git_control.py
```

Expect refusal of an unrecognized key, acceptance after selection and rejection of the old revision as a continuation. The resulting catalogue SHA-256 must equal the one reported by the Python reader. Pass the replay directory printed by a full run as the positional argument to check the separately held texts too.

## Prepare and check the existing projects

Use a fresh virtual environment if `local/lab-env` does not already exist. [prepare.py](prepare.py) pins and checks the public source archives. [editions.py](editions.py) checks whole texts and only downloads a missing file during explicit setup. Changes to upstream bytes require review. The sources, applications, virtual machines, books and replay folders under `local/` are ignored by Git.

```sh
uv --cache-dir local/uv-cache venv --python 3.12 local/lab-env
uv --cache-dir local/uv-cache pip install --only-binary=:all: --python local/lab-env/bin/python -r handoff/requirements.txt
local/lab-env/bin/python -IB handoff/prepare.py
local/lab-env/bin/python -IB handoff/editions.py
local/lab-env/bin/python -IB handoff/zhicang.py
```

The [Zhicang control](../research/zhicang.md) tests both a standalone installation and quorum rules. The optional [OpenBookSearch control](gutenberg_control.py) needs the [official Gutenberg CSV](https://www.gutenberg.org/cache/epub/feeds/pg_catalog.csv), either plain or gzipped. Supply its path as the first argument. With no argument it uses the original Mac’s `local/pg_catalog-2026-12-20.csv.gz`. The control intercepts the live HTTP client and forces offline fallback. Different catalogue dates can change totals.

## Generate a fresh history and transfer the works

Tested with Python 3.12.16, Node 26.12.1, Kubo 0.43.2 on PATH as `ipfs`, and libtorrent 2.1.1 on Apple silicon. The following dependencies are separate from this repository.

* `MODELSWARM_ROOT` defaults to `../modelswarm`. The trial uses [14c2a9a](https://github.com/bitsocialnet/modelswarm/tree/14c2a9ab158292318d0204e8e4c5e7dc198e6273) with its JavaScript dependencies installed. The Python processes use its packing and loopback exchange code. Node uses the portable record encoder and discussion verifiers.
* `PKC_ROOT` defaults to `../gitcommons`. Set it to the absolute path of a Node project with `@pkcprotocol/pkc-js@0.0.198` and a compatible native SQLite binding installed. The experiment resolves the SDK there. It does not import GitCommons application code. The local ModelSwarm directory had a different SDK installed.
* The full test needs working loopback sockets. Do not start a public Kubo daemon. The code creates isolated stores and ephemeral private networks. The live community test checks listeners and connected peers. Torrent endpoints are restricted to 127.0.0.1.

```sh
local/lab-env/bin/python -B handoff/test_reader.py
local/lab-env/bin/python -IB handoff/referral.py
local/lab-env/bin/python -Bu handoff/trial.py --communities
```

The [referral control](referral.py) separately checks whether previously pinned Zhicang peers can introduce unknown curators. No HTTP service is involved. Omit `--communities` from the last command to skip community relaying while keeping PKC signing, hybrid transfers, offline IPFS and Mac client checks. Each successful trial prints a new path under `local/runs/`. It contains the public history, choices, exported catalogues, an OPDS feed and copies of the three texts. Do not mistake it for a private application backup.

## Include a blank Linux reader

This optional step requires an Apple silicon Mac supporting Virtualization.framework, Swift, codesign, curl, tar and uv. Setup prepares a kernel, a small Alpine userspace, a Python runtime, [Vellum v0.1.0](https://github.com/francofgp/vellum/releases/tag/v0.1.0) and its ARM libraries under `local/guest/`. The launcher is signed ad hoc for local virtualization. No package is installed into the host operating system. Upstream mirrors may rotate the pinned kernel or Debian package builds.

```sh
sh handoff/guest/setup.sh
local/lab-env/bin/python -Bu handoff/trial.py --communities --guest
```

The Linux reader asks for each item after boot. The host fetches through the surviving keeper during the trial. Expect a refusal before approval and matching `GUEST PASS` and host `PASS` digests. Every run generates fresh keys. The catalogue hash should remain constant.

To rerun just the Linux reader, pass a completed trial’s replay directory to `local/lab-env/bin/python -IB handoff/guest/boot.py`. That mode reads saved files directly. To recheck community replacement alone, pass the same directory to `local/lab-env/bin/python -Bu handoff/community.py`. Never supply untrusted artifacts to the lab harness.

## What connects the programs?

[record.mjs](record.mjs) creates one native PKC publication per signer process. [curator.py](curator.py) binds the previous record digest, sequence, collection name and exact new JSON Lines digest, count and byte length. [community.mjs](community.mjs) verifies the delivered crosspost separately. [community.py](community.py) reconstructs the chain over a private IPFS connection. [transport.py](transport.py) checks both torrent identities and payload traffic.

[reader.py](reader.py) independently verifies a narrow PKC profile in Python. It requires the five signed fields, checks Ed25519 over canonical CBOR, derives the author ID, verifies lineage and applies the reader’s policy. It rebuilds SQLite FTS5 and commits the accepted head in the same transaction. This is a lab format with tight size limits. Use fresh scratch databases only. [clients.py](clients.py) handles Mac interoperability. [guest/replay.py](guest/replay.py) drives the unmodified Vellum and Swarmholler executables on Linux.
