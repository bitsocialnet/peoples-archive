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
import threading

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "cross-app"), str(ROOT / "handoff")]
from lab import actor, check_private, isolated, kubo
from editions import BOOKS, source
from reader import require
from transport import hybrid, lt, packing
sys.path.insert(0, str(ROOT / "desktop/src"))
from torrent import transfer
import peer_discovery


def run_seed(meta, parent, routers, queue, stop):
    def ready(event, **details):
        if event == "seeding":
            queue.put(int(details["peer"].split(":")[-1]))

    stats = peer_discovery.seed(lt.torrent_info(meta), parent, routers, ready, stop)
    queue.put(stats)


class Seed:
    """One real libtorrent process, with a copy that belongs only to it."""

    def __init__(self, path, pg, routers, retained=None):
        title, author, year, sha256 = BOOKS[pg]
        folder = path / f"pg-{pg}"
        folder.mkdir(parents=True)
        text = folder / "book.txt"
        data = retained.read_bytes() if retained else source(pg)
        require(hashlib.sha256(data).hexdigest() == sha256, "retained edition changed")
        text.write_bytes(data)
        meta, info = packing.build(folder.name, {text.name: text}, "indexed")
        ids = packing.identity(info)
        self.row = dict(title=title, author=author, pg=pg, year=year, sha256=sha256,
                        bytes=text.stat().st_size, v1=ids["infohash_v1"], v2=ids["infohash_v2"],
                        torrent=base64.b64encode(meta).decode(), routers=routers)
        ctx = multiprocessing.get_context("spawn")
        self.queue = ctx.Queue()
        self.stop = ctx.Event()
        self.process = ctx.Process(target=run_seed, args=(meta, path, routers, self.queue, self.stop))
        self.stats = None

    def start(self):
        self.process.start()
        self.port = self.queue.get(timeout=15)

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


def publish(stack, directory, key, swarm, routers, parent, name, books, retained=None):
    home = parent / "node"
    node = stack.enter_context(actor(home, swarm, [directory]))
    seeds = {}
    for pg in books:
        seed = Seed(parent / "seeds", pg, routers, (retained or {}).get(pg))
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
    print("Published", name, "·", entry.author, "·", entry.post)
    return entry


def discuss(directory, key, swarm, parent):
    # Readers write from a node of their own, apart from every publisher.
    home = parent / "readers"
    with actor(home, swarm, [directory]) as node:
        result = subprocess.run(["node", "desktop/lab/discuss.mjs"], cwd=ROOT, timeout=60,
                                input=json.dumps(dict(**node, communityPublicKey=key)),
                                env=isolated(home), capture_output=True, text=True)
        if result.returncode:
            raise RuntimeError(result.stderr.replace(node["rpc"], "[private node]")[:1800])


def acquire(directory, key, swarm, pg, original, folder):
    # Keep only verified bytes, not a local copy of the old announcement DAG.
    # Each new publisher will pack, sign and serve its own independent snapshot.
    with tempfile.TemporaryDirectory(dir=folder) as temp:
        home = Path(temp) / "acquisition"
        with actor(home, swarm, [directory]) as node:
            request = dict(**node, directory=key, pg=pg, sha256=BOOKS[pg][3])
            result = subprocess.run(["node", "desktop/lab/select.mjs"], cwd=ROOT, timeout=40,
                                    input=json.dumps(request), text=True, capture_output=True, env=isolated(home))
            require(result.returncode == 0 and result.stdout, "could not discover the original edition")
            selected = json.loads(result.stdout)
            require(selected["post"] == original.post and selected["author"] == original.author,
                    "unexpected original publisher")
            transfer(Path(temp), selected["book"], "download", threading.Event())
            output = folder / f"retained-{pg}.txt"
            (Path(temp) / f"pg-{pg}/book.txt").rename(output)
    require(hashlib.sha256(output.read_bytes()).hexdigest() == BOOKS[pg][3], "bad acquisition")
    print("Northstar retained", output.stat().st_size, "bytes from the original via BitTorrent")
    return output


@dataclass
class Network:
    connection: dict
    original: Indexer
    north: Indexer
    river: Indexer
    publishers: ExitStack
    swarm: str
    root: Path

    @contextmanager
    def after_publishers(self):
        # Pin only what the first reader actually fetched while browsing.
        # No catalogue or book address is passed to the second reader.
        keeper = self.root / "new-reader"
        stored = set(kubo(keeper, "refs", "local").decode().splitlines())
        for index in (self.north, self.river):
            # Kubo lists its blockstore using raw CIDv1 regardless of the
            # original DAG-PB codec. Preserve the hash when comparing.
            raw = kubo(keeper, "cid", "format", "-v=1", "--mc=raw", "-b=base32", index.cid).decode().strip()
            require(raw in stored, "reader did not retain the retrieved IPFS block")
            kubo(keeper, "pin", "add", index.cid)
        self.publishers.close()
        require(not self.north.home.exists() and not self.river.home.exists(), "publisher storage still present")
        print("All three publishers and all original seeds gone · first reader pins two IPFS catalogues")
        fresh = self.root / "successor"
        require(not fresh.exists(), "successor is warm")
        with actor(fresh, self.swarm, [self.root / "directory"]) as node:
            yield dict(**node, directory=self.connection["directory"])


@contextmanager
def network(progress=lambda _: None):
    # Keep the independent directory up throughout. The final desktop reader
    # and its PKC node do not exist during the initial preservation transfer.
    with tempfile.TemporaryDirectory(prefix="pa-net-") as temp, ExitStack() as live:
        base = Path(temp).resolve()
        swarm = secrets.token_hex(32)
        routers = []
        for _ in range(3):
            node = peer_discovery.router(routers)
            live.callback(node.pause)
            routers.append(node.listen_port())
        peer_discovery.check_routers(routers)
        directory = base / "directory"
        key = live.enter_context(actor(directory, swarm, [], "Open library directory"))["key"]
        publishers = live.enter_context(ExitStack())
        pub_home = Path(publishers.enter_context(tempfile.TemporaryDirectory(dir=base)))
        progress("publish")
        with tempfile.TemporaryDirectory(dir=base) as old, ExitStack() as first:
            original = publish(first, directory, key, swarm, routers, Path(old), "First Editions", [42324])
            for name in ("north", "river"):
                (pub_home / name).mkdir()
            progress("acquire")
            copy = acquire(directory, key, swarm, 42324, original, Path(old))
            progress("index")
            north = publish(publishers, directory, key, swarm, routers, pub_home / "north",
                            "Northstar Library", [42324, 41445], retained={42324: copy})
            river = publish(publishers, directory, key, swarm, routers, pub_home / "river",
                            "Riverbank Books", [41445, 46])
            require(len({i.author for i in [original, north, river]}) == 3, "publisher identity reused")
            require(original.seeds[42324].row["v2"] == north.seeds[42324].row["v2"], "different book")
            require(original.seeds[42324].port != north.seeds[42324].port, "same seed")
            require(all(seed.port not in routers for index in (original, north, river)
                        for seed in index.seeds.values()), "bootstrap accidentally named a seed")
            discuss(directory, key, swarm, Path(old))
            progress("retire")
        require(not Path(old).exists() and original.seeds[42324].process.exitcode == 0, "origin still running")
        require(original.seeds[42324].stats["uploaded"] == north.seeds[42324].row["bytes"],
                "original transfer did not match retained copy")
        print("Original PKC, IPFS and seed stopped. Original storage retired.")
        progress("reader")
        fresh = base / "new-reader"
        require(not fresh.exists(), "reader is warm")
        node = live.enter_context(actor(fresh, swarm, [directory]))
        print("Fresh PKC reader connected. Discovering via", key)
        yield Network(dict(**node, directory=key), original, north, river, publishers, swarm, base)
        check_private(directory)
