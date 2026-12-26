"""Tiny single-job worker. No URL fetcher, trackers, web seeds or ambient user config."""
import base64
import hashlib
import json
from pathlib import Path
import re
import select
import signal
import sys

# Packaged builds put only the vetted runtime and ModelSwarm modules here.
sys.path.insert(0, str(Path(__file__).resolve().parent))
import libtorrent as lt
from modelswarm import hybrid, packing
from modelswarm.cache import _open_regular


class Stop:
    requested = False

    def stop(self, *_):
        self.requested = True

    def is_set(self):
        # The parent keeps the pipe open. Stop on EOF even if it dies abruptly.
        return self.requested or bool(select.select([sys.stdin], [], [], 0)[0])


def emit(event, **details):
    print(json.dumps(dict(event=event, **details)), flush=True)


def inspect_torrent(folder, book):
    if (type(book["pg"]) is not int or not 1 <= book["pg"] <= 99999999
            or type(book["bytes"]) is not int or not 1 <= book["bytes"] <= 16 * 1024 * 1024
            or type(book["port"]) is not int or not 1024 <= book["port"] <= 65535
            or len(book["torrent"]) > 65536):
        raise ValueError("Invalid book fields")
    path = folder / "metadata.torrent"
    with path.open("xb") as out:
        out.write(base64.b64decode(book["torrent"], validate=True))
    torrent, info, files = hybrid.read_torrent(path)
    ids = packing.identity(info, book["v1"], book["v2"])
    hashes = torrent.info_hashes()
    if (ids["name"] != f'pg-{book["pg"]}' or files != [("book.txt", book["bytes"])]
            or ids["piece_length"] > 1024*1024 or str(hashes.v1) != book["v1"]
            or str(hashes.v2) != book["v2"]
            or set(lt.bdecode(path.read_bytes())) != {b"info", b"piece layers"}):
        raise ValueError("Unexpected torrent")
    return torrent, folder / ids["name"] / "book.txt"


def verify(path, book):
    with _open_regular(path) as stream:
        data = stream.read(book["bytes"] + 1)
    if len(data) != book["bytes"] or hashlib.sha256(data).hexdigest() != book["sha256"]:
        raise ValueError("Book digest mismatch")
    text = data.decode("utf-8-sig")
    match = re.search(r"\[ebook #(\d+)\]", text[:4096], re.I)
    if "\x00" in text or not match or int(match[1]) != book["pg"]:
        raise ValueError("Edition mismatch")


def transfer(folder, book, action, stop):
    torrent, path = inspect_torrent(folder, book)
    if action == "seed":
        verify(path, book)
        stats = hybrid.exchange(torrent, folder, 0, [], 86400, emit, stop)
    elif action == "download":
        if path.parent.exists():
            raise ValueError("Nonempty staging directory")
        peer = ("127.0.0.1", book["port"])
        emit("connecting")
        stats = hybrid.exchange(torrent, folder, 0, [peer], 9, emit, stop)
        if stats["downloaded"] < book["bytes"]:
            raise ValueError("Incomplete payload")
        verify(path, book)
    else:
        raise ValueError("Unknown action")
    emit("complete", **stats)


if __name__ == "__main__":
    stop = Stop()
    signal.signal(signal.SIGTERM, stop.stop)
    signal.signal(signal.SIGINT, stop.stop)
    try:
        job = json.loads(sys.stdin.buffer.readline(100000))
        transfer(Path.cwd().resolve(), job["book"], job["action"], stop)
    except TimeoutError:
        emit("error", reason="timeout")
        sys.exit(1)
    except (ValueError, KeyError, TypeError, UnicodeError):
        emit("error", reason="integrity")
        sys.exit(1)
    except Exception:
        emit("error", reason="worker")
        sys.exit(1)
