"""Inside the new VM. Receive history first, then request specific works by citation."""
from base64 import b64decode
import json
from pathlib import Path
import platform
import subprocess
import sys

from reader import digest, install, open_work, require


def fetch(part):
    data = bytearray()
    while len(data) <= 3_000_000:
        print(f"NEED {part} {len(data)}", flush=True)
        chunk = sys.stdin.buffer.readline(4096)
        require(chunk.endswith(b"\n"), "serial channel ended")
        if chunk == b".\n":
            return bytes(data)
        data += b64decode(chunk.rstrip(b"\n"), validate=True)
    raise ValueError("trial payload too large")


def find(expected):
    rows = json.loads(subprocess.check_output(
        [sys.executable, "-B", "/app/swarmholler", "--json", "--catalog", "books",
         "--title", "Frankenstein", "--author", "Shelley"]))
    hits = sorted((-r["source_id"], r["year"]) for r in rows)
    require(hits == expected, "Swarmholler query returned unexpected editions")
    print("GUEST Swarmholler", hits)
    return hits


def read(editions, pg):
    data = fetch(str(pg))
    text = open_work(editions[pg], data)
    require("END OF THE PROJECT GUTENBERG EBOOK" in text, "missing end of book")
    print("GUEST opened", pg, len(data), digest(data))


def main():
    db = Path("/app/swarmholler.db")
    require(not db.exists(), "used index")
    require(set(p.name for p in Path("/sys/class/net").iterdir()) <= {"lo"}, "unexpected network interface")
    print("GUEST", platform.system(), platform.release(), platform.machine(), "no index, no network device")
    trust = json.loads(Path("/trust.json").read_bytes())
    original = fetch("before")
    editions, old = install(db, original, trust)
    initial = find([(41445, "1818")])
    read(editions, initial[0][0])
    new = fetch("after")
    try:
        install(db, new, trust)
    except ValueError as exc:
        require("approval" in str(exc), "unexpected failure")
        print("GUEST refused unselected curator")
    else:
        raise RuntimeError("no approval required")
    trust["follow"][old] = fetch("choice").decode()
    editions, tip = install(db, new, trust)
    hits = find([(41445, "1818"), (42324, "1831")])
    read(editions, hits[-1][0])
    read(editions, 46)
    try:
        install(db, original, trust)
    except ValueError as exc:
        require("stale" in str(exc), "unexpected rollback failure")
    else:
        raise RuntimeError("allowed rollback")
    find(hits)
    print("GUEST PASS", tip, flush=True)


main()
