"""Disposable private network for both the interactive demo and the cold-start test."""
import base64
from contextlib import contextmanager, ExitStack
from dataclasses import dataclass
import hashlib
import json
import multiprocessing
from pathlib import Path
import secrets
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "cross-app"), str(ROOT / "handoff")]
from lab import actor, check_private, isolated, kubo
from editions import BOOKS, source
from reader import require
from transport import hybrid, lt, packing


def run_seed(meta, parent, queue, stop):
    def ready(event, **details):
        if event == "seeding":
            queue.put(int(details["peer"].split(":")[-1]))

    stats = hybrid.exchange(lt.torrent_info(meta), parent, 0, [], 86400, ready, stop)
    queue.put(stats)


class Seed:
    """One real libtorrent process, with a copy that belongs only to it."""

    def __init__(self, path, pg):
        title, author, year, sha256 = BOOKS[pg]
        folder = path / f"pg-{pg}"
        folder.mkdir(parents=True)
        text = folder / "book.txt"
        text.write_bytes(source(pg))
        meta, info = packing.build(folder.name, {text.name: text}, "indexed")
        ids = packing.identity(info)
        self.row = dict(title=title, author=author, pg=pg, year=year, sha256=sha256,
                        bytes=text.stat().st_size, v1=ids["infohash_v1"], v2=ids["infohash_v2"],
                        torrent=base64.b64encode(meta).decode())
        ctx = multiprocessing.get_context("spawn")
        self.queue = ctx.Queue()
        self.stop = ctx.Event()
        self.process = ctx.Process(target=run_seed, args=(meta, path, self.queue, self.stop))
        self.stats = None

    def start(self):
        self.process.start()
        self.row["port"] = self.queue.get(timeout=15)

    def close(self):
        if self.stats is None:
            self.stop.set()
            self.process.join(18)
            if self.process.is_alive():
                self.process.kill()
                self.process.join()
                raise RuntimeError("seed did not stop")
            require(self.process.exitcode == 0, "seed failed")
            self.stats = self.queue.get(timeout=3)
            self.queue.close()
        return self.stats


@dataclass
class Indexer:
    name: str
    home: Path
    author: str
    post: str
    cid: str
    seeds: dict


def publish(stack, directory, key, swarm, parent, name, books):
    home = parent / "node"
    node = stack.enter_context(actor(home, swarm, [directory]))
    seeds = {}
    for pg in books:
        seed = Seed(parent / "seeds", pg)
        stack.callback(seed.close)
        seed.start()
        seeds[pg] = seed
    data = json.dumps({"books": [seed.row for seed in seeds.values()]}, separators=(",", ":")).encode()
    cid = kubo(home, "add", "-Q", "--cid-version=0", "--raw-leaves=false", "-", data=data).decode().strip()
    require(kubo(home, "cat", cid) == data, "local catalogue round trip")
    head = dict(schema="peoples-archive/index/1", name=name, revision=1, cid=cid,
                bytes=len(data), sha256=hashlib.sha256(data).hexdigest(), count=len(books))
    result = subprocess.run(["node", "desktop/lab/publish.mjs"], cwd=ROOT, timeout=50,
                            input=json.dumps(dict(**node, communityPublicKey=key, head=head)),
                            env=isolated(home), capture_output=True, text=True)
    if result.returncode:
        raise RuntimeError(result.stderr.replace(node["rpc"], "[private node]")[:1800])
    entry = Indexer(name, home, cid=cid, seeds=seeds, **json.loads(result.stdout))
    print("Published", name, "·", len(books), "editions ·", entry.post)
    return entry


@dataclass
class Network:
    connection: dict
    original: Indexer
    north: Indexer
    river: Indexer


@contextmanager
def network():
    # Keep the independent directory up throughout. No reader exists while the
    # original is running. Peer links bootstrap IPFS, never pass book metadata.
    with tempfile.TemporaryDirectory(prefix="pa-net-") as temp, ExitStack() as live:
        base = Path(temp).resolve()
        swarm = secrets.token_hex(32)
        directory = base / "directory"
        key = live.enter_context(actor(directory, swarm, [], "Open library directory"))["key"]
        with tempfile.TemporaryDirectory(dir=base) as old, ExitStack() as first:
            original = publish(first, directory, key, swarm, Path(old), "First Editions", [42324])
            for name in ("north", "river"):
                (base / name).mkdir()
            north = publish(live, directory, key, swarm, base / "north", "Northstar Library", [42324, 41445])
            river = publish(live, directory, key, swarm, base / "river", "Riverbank Books", [41445, 46])
            require(len({i.author for i in [original, north, river]}) == 3, "publisher identity reused")
            require(original.seeds[42324].row["v2"] == north.seeds[42324].row["v2"], "different book")
            require(original.seeds[42324].row["port"] != north.seeds[42324].row["port"], "same seed")
        require(not Path(old).exists() and original.seeds[42324].process.exitcode == 0, "origin still running")
        print("Original PKC, IPFS and seed stopped. Original storage retired.")
        fresh = base / "new-reader"
        require(not fresh.exists(), "reader is warm")
        node = live.enter_context(actor(fresh, swarm, [directory, north.home, river.home]))
        print("Fresh PKC reader connected. Discovering via", key)
        yield Network(dict(**node, directory=key), original, north, river)
        check_private(directory)
