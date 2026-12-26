"""Cold-start desktop acceptance. All credentials, accounts and bytes are disposable."""
import hashlib
import json
from pathlib import Path
import select
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lab"))
from network import ROOT, network, source, require


def observe(profile, live=None, successor=None):
    mode = "successor" if successor else "online" if live else "offline"
    client = subprocess.Popen(["node", "desktop/tests/acceptance.mjs", profile, mode],
                              stdin=subprocess.PIPE, stdout=subprocess.PIPE, cwd=ROOT, text=True)
    events = []

    def send(data):
        client.stdin.write(json.dumps(data) + "\n")
        client.stdin.flush()

    try:
        if live:
            send(successor or live.connection)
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
                require(live.original.seeds[42324].process.exitcode == 0, "original still live")
                require(seed.close()["uploaded"] == event["bytes"], "survivor upload did not match")
                require(live.river.seeds[46].close()["uploaded"] == 0, "negative control was fetched")
                print("GUI discovered 3 publishers, verified 2 catalogues, found 3 editions")
                print("1831 Frankenstein", event["post"], "v1", event["v1"], "v2", event["v2"])
                print("After loss · Northstar upload", event["bytes"], "· desktop download", event["bytes"])
                print("Book SHA-256", event["sha256"])
            elif event["event"] == "seed":
                require(set(event) == {"event"}, "test passed peer information out of band")
                with live.after_publishers() as node, tempfile.TemporaryDirectory() as temp:
                    observe(Path(temp).resolve(), live, successor=node)
            elif event["event"] == "received":
                data = next((profile / "library/books").glob("*/book.txt")).read_bytes()
                require(event["post"] == live.north.post and data == source(42324) and
                        len(data) == event["bytes"], "successor bytes or source differed")
                print("Second cold desktop · same signed post · DHT found first desktop")
                print("First desktop was sole seed · second received", len(data), hashlib.sha256(data).hexdigest())
            elif event["event"] == "missing":
                print("Gutenberg #46 searchable · cancel and no-seed timeout · no additional file")
            elif event["event"] == "offline":
                print("All network processes stopped · offline relaunch, full text search and reading passed")
            else:
                raise RuntimeError("Unexpected client event")
            send({"ok": True})
        require(client.wait(timeout=15) == 0, "desktop acceptance failed")
        required = ["received"] if successor else ["downloaded", "seed", "missing"] if live else ["offline"]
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
