"""Fixture-only BitTorrent sessions on 127.0.0.1. Kubo stores stay offline."""
import multiprocessing
import os
from pathlib import Path
import queue
import subprocess
import sys
import threading
from time import monotonic

import libtorrent as lt

from reader import digest, require

MODELSWARM = Path(os.environ.get("MODELSWARM_ROOT", Path(__file__).resolve().parents[2] / "modelswarm"))
sys.path.insert(0, str(MODELSWARM / "cli/src"))
from modelswarm import hybrid, packing


def ipfs(home, *args, data=None, check=True):
    env = {"HOME": str(home), "IPFS_PATH": str(home / "ipfs"), "PATH": os.environ["PATH"]}
    return subprocess.run(["ipfs", "--offline", *args], env=env, input=data, capture_output=True,
                          check=check, timeout=30)


def initialize(home):
    home.mkdir(parents=True, exist_ok=True)
    ipfs(home, "init", "--empty-repo", "--profile=test")


def preserve(home, data, target):
    """Export a whole verified IPFS DAG to portable cold storage."""
    cid = ipfs(home, "add", "-Q", "--cid-version=1", "--raw-leaves=true", "-", data=data).stdout.decode().strip()
    car = ipfs(home, "dag", "export", cid).stdout
    target.mkdir(parents=True)
    (target / "work.car").write_bytes(car)
    return cid


def retrieve(home, cid, car):
    ipfs(home, "dag", "import", "--silent", str(car))
    return ipfs(home, "cat", cid).stdout


def seed(meta, parent, messages, stop):
    def ready(event, **details):
        if event == "seeding":
            messages.put(("ready", details["peer"]))

    try:
        stats = hybrid.exchange(lt.torrent_info(meta), parent, 0, [], 25, ready, stop)
        messages.put(("done", stats))
    except Exception as error:
        messages.put(("error", str(error)))
        raise


def transfer(source, recipient, label):
    """Only take metainfo from local fixture paths, never user-supplied torrents."""
    source, recipient = source.resolve(), recipient.resolve()
    paths = {p.name: p for p in source.iterdir() if p.is_file()}
    require(bool(paths) and all(p.name in ("work.car", "history.json") for p in paths.values()), "trial files only")
    meta, info = packing.build(source.name, paths, "indexed")
    ids = packing.identity(info)
    check = lt.torrent_info(meta).info_hashes()
    require(str(check.v1) == ids["infohash_v1"] and str(check.v2) == ids["infohash_v2"], "hybrid identity")
    recipient.mkdir(exist_ok=True, parents=True)
    out = recipient / source.name
    require(not out.exists(), "recipient already has the payload")
    ctx = multiprocessing.get_context("spawn")
    messages, stop = ctx.Queue(), ctx.Event()
    sender = ctx.Process(target=seed, args=(meta, source.parent, messages, stop))
    start = monotonic()
    sender.start()
    try:
        event, value = messages.get(timeout=12)
        require(event == "ready", f"seed failed: {value}")
        address = hybrid.address(value)
        received = hybrid.exchange(lt.torrent_info(meta), recipient, 0, [address], 15,
                                   lambda *a, **k: None, threading.Event())
        stop.set()
        event, stats = messages.get(timeout=18)
        require(event == "done", f"seed error: {stats}")
        require(received["downloaded"] >= ids["bytes"] and stats["uploaded"] >= ids["bytes"], "no wire evidence")
    except queue.Empty as exc:
        raise TimeoutError("no response from local seed") from exc
    finally:
        stop.set()
        sender.join(timeout=3)
        if sender.is_alive():
            sender.terminate()
            sender.join(timeout=3)
        messages.close()
    require(sender.exitcode == 0, "seed failed to exit cleanly")
    for name, file in paths.items():
        require(digest((out / name).read_bytes()) == digest(file.read_bytes()), "changed in transit")
    print(f"BT {label}  {ids['bytes']} bytes  {monotonic()-start:.2f}s  hybrid v1 + v2 verified", flush=True)
    return out
