"""Force a stale-only reply before a live seed even exists."""
import base64
from contextlib import ExitStack
from pathlib import Path
import sys
import tempfile
import threading
import time

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lab"))
from network import Seed, peer_discovery, lt, require, source


def trial():
    with tempfile.TemporaryDirectory() as temp, ExitStack() as stack:
        root = Path(temp).resolve()
        routers, nodes = [], []
        for _ in range(3):
            node = peer_discovery.router(routers)
            nodes.append(node)
            routers.append(node.listen_port())
            stack.callback(node.pause)
        stale = Seed(root / "old", 42324, routers)
        stale.start()
        stack.callback(stale.close)
        torrent = lt.torrent_info(base64.b64decode(stale.row["torrent"]))
        key = torrent.info_hashes().v1
        limit = time.monotonic() + 10
        while not any(isinstance(a, lt.dht_announce_alert) and a.port == stale.port and a.info_hash == key
                      for node in nodes for a in node.pop_alerts()):
            require(time.monotonic() < limit, "original failed to announce")
            time.sleep(.025)
        stale.close()
        late = Seed(root / "replacement", 42324, routers)
        target = root / "cold"
        target.mkdir()
        hits = []

        def observe(event, count):
            require(event == "candidates", "unknown transfer event")
            hits.append(count)
            print("DHT candidates during the same download", count)
            if count == 1:
                require(not late.process.is_alive(), "replacement started early")
                # Only the old endpoint existed when this lookup completed.
                late.start()
                stack.callback(late.close)
                require(stale.port != late.port, "endpoint reused")

        stats = peer_discovery.receive(torrent, target, routers, observe, threading.Event())
        require(hits == [1, 2], "expected stale then live discovery")
        data = (target / "pg-42324/book.txt").read_bytes()
        require(data == source(42324), "unexpected content")
        require(late.close()["uploaded"] == len(data) == stats["downloaded"], "payload mismatch")
        print("PASS · stale first reply · second endpoint discovered during transfer ·", len(data), "bytes")


if __name__ == "__main__":
    trial()
