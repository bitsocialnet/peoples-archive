"""Control experiment using unmodified Zhicang 1.4.1 library, chain, FTS and feed APIs."""
import hashlib
import io
import json
import os
from pathlib import Path
import sys
import tempfile
from contextlib import closing

if not __debug__:
    raise RuntimeError("Run these checks without Python optimization")

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "local/upstream/zhicang"))
for var in list(os.environ):
    if var.startswith("ZC_"):
        del os.environ[var]

import chain_node
import explorer
import governance
import library
import migrator
import preservation
import swarmholler
import ziokt_instance


def snapshot(n):
    rows = [[f"Rain Almanac volume {i}", "local trial", 0.001, 1, None, 1, 0] for i in range(1, n + 1)]
    return {"stats": {"total": n, "total_tb": n * 0.000001, "critical": 0, "scrape_time": f"2026-12-2{n}T12:00:00Z"}, "rows": rows}


def catalogue_digest(snap):
    encoded = json.dumps(snap, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode()
    return hashlib.sha256(encoded).hexdigest()


def check_chain(node, snap):
    db = chain_node.chain_db_path(node)
    entries = explorer.list_catalogs(db, explorer.default_chain())["catalogs"]
    assert entries[0]["sha256"] == catalogue_digest(snap)
    assert entries[0]["records"] == len(snap["rows"])
    assert swarmholler.search(node, snap, query="Almanac")["count"] == len(snap["rows"])


def trial(work, count):
    # A and B initially co-sign. In the 2-of-3 case C is also preauthorized.
    keys = [os.urandom(32) for _ in range(count)]
    genesis = governance.init_federation_genesis([
        {"public_key": governance.security.sign({}, key, "probe")["public_key"], "label": f"editor-{i}"}
        for i, key in enumerate(keys)
    ], quorum_threshold=2)
    peer = work / "peer"
    peer.mkdir(parents=True)
    with tempfile.TemporaryDirectory(dir=work) as temp:
        founder = Path(temp)
        governance.apply_federation_genesis(founder, genesis)
        snap = snapshot(1)
        chain_node.anchor_catalog(founder, snap, priv_key=keys[0], cosigner_keys=[keys[1]])
        # Keep the blocks, snapshot and books separately, as an ordinary operator must.
        (peer / "blocks").write_text(json.dumps(chain_node.export_blocks(founder)))
        (peer / "snapshot").write_text(json.dumps(snap))
        with closing(library.Library(founder)) as lib:
            work_bytes = b"Rain Almanac, volume one. Rain on the copper sill at dawn. " + os.urandom(8).hex().encode()
            book_id = hashlib.sha256(work_bytes).hexdigest()
            lib.ingest({"title": "Rain Almanac 1.txt", "license": "CC0-1.0", "source": "trial",
                        "authorized": True}, io.BytesIO(work_bytes), len(work_bytes))
            migrator.export_instance_bundle(founder, lib, peer / "books.zip")
            del work_bytes
    del keys[0], snap
    assert not founder.exists()
    # Read a retained copy in a new data directory with a separately trusted genesis.
    reader = work / "reader"
    governance.apply_federation_genesis(reader, genesis)
    blocks = json.loads((peer / "blocks").read_bytes())
    assert "Rain Almanac" not in json.dumps(blocks)
    assert chain_node.import_blocks(reader, blocks)["tip_height"] == 1
    check_chain(reader, json.loads((peer / "snapshot").read_bytes()))
    with closing(library.Library(reader)) as lib:
        assert not lib.all("select id from books where id=?", book_id)
        migrator.import_instance_bundle(reader, lib, peer / "books.zip", restore_configs=False)
        assert hashlib.sha256(lib.read(book_id)).hexdigest() == book_id
    print(f"2/{count} PASS  retained blocks + separate snapshot + migration ZIP restored, searchable, book readable")

    # A previously unknown curator cannot unilaterally change a federation.
    stranger = os.urandom(32)
    try:
        chain_node.anchor_catalog(reader, snapshot(2), priv_key=stranger)
    except PermissionError as exc:
        assert "unauthorized block proposer" in str(exc)
    else:
        raise AssertionError("Unexpected publisher accepted")
    try:
        chain_node.anchor_catalog(reader, snapshot(2), priv_key=keys[0], cosigner_keys=keys[1:])
    except PermissionError as exc:
        assert count == 2 and "quorum requires 2 commits, got 1" in str(exc)
        print(f"2/{count} STOP  {exc}")
        return
    assert count == 3
    # A third install receives only exported blocks, a separate snapshot and prior trust.
    fresh = work / "fresh"
    governance.apply_federation_genesis(fresh, genesis)
    assert chain_node.import_blocks(fresh, chain_node.export_blocks(reader))["tip_height"] == 2
    latest = snapshot(2)
    check_chain(fresh, latest)
    feed = preservation.render_opds(latest, "https://example.invalid")
    parsed = migrator.parse_opds_feed(feed)
    assert parsed["count"] == 2 and all(not item["links"] for item in parsed["entries"])
    print("2/3 PASS  survivors signed revision 2, fresh import verified and searched. 2 OPDS entries, 0 acquisition links")



def standalone(work):
    # No federation configured. Check the actual defaults as well as curated quorums.
    work.mkdir()
    with tempfile.TemporaryDirectory(dir=work) as temp:
        first = Path(temp)
        ziokt_instance.bootstrap(first)
        chain_node.anchor_catalog(first, snapshot(1))
        history = chain_node.export_blocks(first)
    replacement = work / "replacement"
    ziokt_instance.bootstrap(replacement)
    assert chain_node.import_blocks(replacement, history)["tip_height"] == 1
    chain_node.anchor_catalog(replacement, snapshot(2))
    clean = work / "new"
    ziokt_instance.bootstrap(clean)
    blocks = chain_node.export_blocks(replacement)
    assert chain_node.import_blocks(clean, blocks)["tip_height"] == 2
    check_chain(clean, snapshot(2))
    rows = explorer.list_catalogs(chain_node.chain_db_path(clean), explorer.default_chain())["catalogs"]
    assert rows[0]["publisher"] != rows[1]["publisher"]
    print("Default PASS  second installation signed the continuation, third imported both commitments")
    os.environ["ZC_DATA"] = str(clean)
    import mesh
    # Compare both official code paths for the exact same synthetic bytes. Never start share().
    data = mesh.encode(snapshot(2))
    assert mesh.digest(data) == rows[0]["sha256"]
    btih = str(mesh.ticket(data).info_hashes().v1)
    print("Native anchor", rows[0]["btih"], "mesh ticket", btih)
    assert rows[0]["btih"] != btih, "Reassess the transport finding on this revision"
    print("Different native and mesh torrent identifiers confirmed")
    try:
        latest = mesh.latest()
        print("Default mesh selected revision 2?", bool(latest and latest["sha256"] == rows[0]["sha256"]))
    except FileNotFoundError as e:
        print("Default mesh lookup needs", Path(e.filename).name)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as temp:
        for size in (2, 3):
            trial(Path(temp) / str(size), size)
        standalone(Path(temp) / "standalone")
