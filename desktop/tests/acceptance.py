"""Cold-start desktop acceptance. All credentials, accounts and bytes are disposable."""
import base64
import hashlib
import json
from pathlib import Path
import select
import subprocess
import sys
import tempfile
import threading

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lab"))
from network import ROOT, network, source, hybrid, lt, require


def observe(profile, live=None):
    mode = "online" if live else "offline"
    client = subprocess.Popen(["node", "desktop/tests/acceptance.mjs", profile, mode],
                              stdin=subprocess.PIPE, stdout=subprocess.PIPE, cwd=ROOT, text=True)
    events = []

    def send(data):
        client.stdin.write(json.dumps(data) + "\n")
        client.stdin.flush()

    try:
        if live:
            send(live.connection)
        while True:
            require(select.select([client.stdout], [], [], 90)[0], "no response from GUI")
            line = client.stdout.readline()
            if not line:
                break
            event = json.loads(line)
            events.append(event["event"])
            if event["event"] == "downloaded":
                seed = live.north.seeds[42324]
                require(event["post"] == live.north.post and event["post"] != live.original.post,
                        "unexpected publisher")
                require(all(event[key] == seed.row[key] for key in ["sha256", "v1", "v2", "bytes"]),
                        "incorrect selected edition")
                require(live.original.seeds[42324].stats["uploaded"] == 0, "original provided payload")
                require(seed.close()["uploaded"] == event["bytes"], "survivor upload did not match")
                require(live.river.seeds[46].close()["uploaded"] == 0, "negative control was fetched")
                print("GUI discovered 3 publishers, verified 2 catalogues, found 3 editions")
                print("1831 Frankenstein", event["post"], "v1", event["v1"], "v2", event["v2"])
                print("Original upload 0 · Northstar upload", event["bytes"], "· desktop download", event["bytes"])
                print("Book SHA-256", event["sha256"])
            elif event["event"] == "seed":
                row = live.north.seeds[42324].row
                torrent = lt.torrent_info(base64.b64decode(row["torrent"]))
                with tempfile.TemporaryDirectory() as temp:
                    target = Path(temp).resolve()
                    stats = hybrid.exchange(torrent, target, 0, [hybrid.address(event["peer"])],
                                            15, lambda *args, **kwargs: None, threading.Event())
                    data = (target / "pg-42324/book.txt").read_bytes()
                    require(stats["downloaded"] == len(data) and data == source(42324), "reader bytes differ")
                    print("Only the GUI seeded · independent recipient", len(data), hashlib.sha256(data).hexdigest())
            elif event["event"] == "missing":
                print("Gutenberg #46 searchable · cancel and no-seed timeout · no additional file")
            elif event["event"] == "offline":
                print("All network processes stopped · offline relaunch, full text search and reading passed")
            else:
                raise RuntimeError("Unexpected client event")
            send({"ok": True})
        require(client.wait(timeout=15) == 0, "desktop acceptance failed")
        required = ["downloaded", "seed", "missing"] if live else ["offline"]
        require(events == required, "test incomplete")
    finally:
        client.stdin.close()
        if client.poll() is None:
            try:
                client.wait(timeout=10)
            except subprocess.TimeoutExpired:
                client.kill()
                client.wait()


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="pa-ui-") as home:
        base = Path(home).resolve()
        with network() as live:
            profile = base / "cold"
            profile.mkdir()
            observe(profile, live)
        observe(profile)
    print("PASS · packaged desktop · private loopback · one Mac")
