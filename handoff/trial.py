"""One-machine handoff with local-only hybrid torrents and offline Kubo repositories."""
from copy import deepcopy
from pathlib import Path
import shutil
import tempfile

import clients
from editions import BOOKS, source
from curator import append, cross_check
from reader import compact, digest, install, open_work, require, snapshot, verify
from transport import initialize, ipfs, preserve, retrieve, transfer

ROOT = Path(__file__).resolve().parents[1]


def add_edition(archive, pg, history=None, trust=None):
    title, author, year, expected = BOOKS[pg]
    data = source(pg)
    cid = preserve(archive, data, archive / str(pg))
    row = dict(pg=pg, title=title, author=author, year=year, bytes=len(data), sha256=expected, cid=cid)
    open_work(row, data)
    return append(history, trust, row)


def publish_to(peer, home, phase, bundle):
    stage = home / phase
    stage.mkdir()
    (stage / "history.json").write_bytes(bundle)
    return transfer(stage, peer, phase) / "history.json"


def founding(peer, backup):
    with tempfile.TemporaryDirectory() as temp:
        origin = Path(temp).resolve()
        initialize(origin)
        first, a = add_edition(origin, 46)
        policy = {"root": a["digest"], "follow": {}}
        second, b = add_edition(origin, 41445, first, policy)
        require(a["address"] != b["address"], "expected different signers")
        # Explicit reader choice, handed over separately from the retained data.
        policy["follow"][a["digest"]] = b["address"]
        policy["checkpoint"] = b["digest"]
        verify(second, policy)
        publish_to(peer, origin, "before", second)
        for pg in (46, 41445):
            transfer(origin / str(pg), peer, f"deposit {pg}")
    require(not origin.exists(), "original store still present")
    # Second custodian repacks solely from the surviving peer.
    for folder in ("before", "46", "41445"):
        transfer(peer / folder, backup, f"replicate {folder}")
    return policy


def recover(pg, editions, peer, home):
    row = editions[pg]
    # The reader has the citation but no bytes. Require a real Kubo miss before asking.
    before = ipfs(home, "cat", row["cid"], check=False)
    require(before.returncode and not before.stdout, "unexpected warm IPFS cache")
    folder = transfer(peer / str(pg), home / "received", f"on demand {pg}")
    data = retrieve(home, row["cid"], folder / "work.car")
    text = open_work(row, data)
    require("END OF THE PROJECT GUTENBERG EBOOK" in text, "missing end of book")
    (home / "books").mkdir(exist_ok=True)
    (home / "books" / f"{pg}.txt").write_bytes(data)
    print(f"Missing -> readable  Gutenberg #{pg}  {len(data)} bytes  SHA-256 {digest(data)[:12]}")


def denied(path, incoming, policy, reason):
    try:
        install(path, incoming, policy)
    except ValueError as exc:
        require(reason in str(exc), "unexpected refusal")
        print("Refused", exc)
        return
    raise RuntimeError(f"expected refusal for {reason}")


def run(home, result):
    with tempfile.TemporaryDirectory() as temp:
        first_keeper = Path(temp).resolve()
        backup = home / "retainer"
        policy = founding(first_keeper, backup)
    require(not first_keeper.exists(), "first keeper still online")
    print("OUTAGE  origin and first retainer gone, signers A and B have exited")
    reader = home / "reader"
    require(not reader.exists(), "fresh reader required")
    initialize(reader)
    db = reader / "swarmholler.db"
    before = transfer(backup / "before", reader, "cold catalogue") / "history.json"
    previous = before.read_bytes()
    editions, head = install(db, previous, policy)
    require(head == policy["checkpoint"], "wrong initial checkpoint")
    clients.swarmholler(reader, [(41445, "1818")])
    recover(41445, editions, backup, reader)
    clients.zhicang(reader / "zhicang", editions, reader / "books", 41445)
    # A new editor gets the old history from a retainer. No original signing material.
    with tempfile.TemporaryDirectory() as temp:
        successor = Path(temp).resolve()
        initialize(successor)
        received = transfer(backup / "before", successor, "inherit") / "history.json"
        updated, c = add_edition(successor, 42324, received.read_bytes(), policy)
        publish_to(backup, successor, "after", updated)
        transfer(successor / "42324", backup, "deposit 1831")
    require(not successor.exists(), "successor store still present")
    current = (transfer(backup / "after", reader, "new catalogue") / "history.json").read_bytes()
    denied(db, current, policy, "approval")
    clients.swarmholler(reader, [(41445, "1818")])
    approved = deepcopy(policy)
    approved["follow"][head] = c["address"]
    editions, new_head = install(db, current, approved)
    denied(db, previous, approved, "stale")
    clients.swarmholler(reader, [(41445, "1818"), (42324, "1831")])
    recover(42324, editions, backup, reader)
    clients.zhicang(reader / "zhicang", editions, reader / "books", 42324)
    clients.openbooksearch(reader)
    recover(46, editions, backup, reader)
    cids = cross_check(current)
    require(len(set(cids)) == 3 and c["cid"] == cids[-1], "publication CID mismatch")
    # Retain public input for a separate, repeatable cold boot. Do not copy any databases or keys.
    result.mkdir()
    (result / "reader-choice.json").write_text(compact(approved))
    for stage in ("before", "after"):
        shutil.copytree(backup / stage, result / stage)
        selected, _ = verify((result / stage / "history.json").read_bytes(), approved)
        (result / stage / "editions.jsonl").write_bytes(snapshot(selected.values()))
    shutil.copytree(reader / "books", result / "books")
    (result / "books/shelf.xml").write_bytes(clients.feed(editions, result / "books"))
    print("PASS  three independent signers, two disappeared stores, three works, current head", new_head)
    print("Replay inputs", result.relative_to(ROOT))


if __name__ == "__main__":
    runs = ROOT / "local/runs"
    runs.mkdir(exist_ok=True, parents=True)
    result = Path(tempfile.mkdtemp(dir=runs)) / "replay"
    with tempfile.TemporaryDirectory() as temp:
        run(Path(temp).resolve(), result)
