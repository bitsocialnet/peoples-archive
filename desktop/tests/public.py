"""The public download worker against a stand-in archive on this Mac.

Nothing here reaches the internet. DHT and trackers are off, the archive is a
local web server, and readers are found by their address.

  "$NATIVE/python/bin/python3.11" -IBS desktop/tests/public.py "$NATIVE"
"""
from concurrent.futures import ThreadPoolExecutor
import faulthandler
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import random
import subprocess
import sys
import tempfile
import threading
import time

NATIVE = Path(sys.argv[1]).resolve()
sys.path.insert(0, str(NATIVE))
import libtorrent as lt
import public

ITEM = "testbook00auth"
faulthandler.dump_traceback_later(60, exit=True)
public.HEAD_START, public.PATIENCE, public.GRACE = .5, 12, 2


class Never:
    def is_set(self):
        return False


class After:
    """Stop once the worker has reported something."""
    def __init__(self, event):
        self.event, self.seen = event, False

    def emit(self, event, **_):
        self.seen |= event == self.event

    def is_set(self):
        return self.seen


def pack(folder, name=ITEM):
    files = lt.file_storage()
    lt.add_files(files, str(folder / name))
    torrent = lt.create_torrent(files, 128 * 1024, lt.create_torrent.v1_only)
    lt.set_piece_hashes(torrent, str(folder))
    raw = lt.bencode(torrent.generate())
    return raw, str(lt.torrent_info(lt.bdecode(raw)).info_hashes().v1)


def make(folder, name=ITEM, pdf=True):
    here = folder / name
    here.mkdir(parents=True)
    noise = random.Random(7)
    if pdf:
        (here / f"{ITEM}.pdf").write_bytes(b"%PDF-1.4\n" + noise.randbytes(3_300_000))
        (here / f"{ITEM}_bw.pdf").write_bytes(b"%PDF-1.4\n" + noise.randbytes(5_000))
    (here / f"{ITEM}_djvu.txt").write_text("The modern Prometheus.\n" * 9000)
    (here / f"{ITEM}_meta.xml").write_bytes(noise.randbytes(70_001))
    return pack(folder, name)


class FakeArchive:
    def __init__(self, root, torrent, mode="ok"):
        self.requests = 0
        fake = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *_):
                pass

            def do_GET(self):
                fake.requests += 1
                _, place, _, name = self.path.split("/", 3)
                if mode in ("down", "gone") or (mode == "no-files" and not name.endswith(".torrent")):
                    return self.send_error({"down": 503}.get(mode, 404))
                if place == "download":
                    host = "example.com" if mode == "elsewhere" else "127.0.0.1:%d" % self.server.server_port
                    self.send_response(302)
                    self.send_header("Location", f"http://{host}/store/{ITEM}/{name}")
                    return self.end_headers()
                data = torrent if name.endswith("_archive.torrent") else (root / ITEM / name).read_bytes()
                if mode == "altered" and name.endswith(".pdf"):
                    data = data[:1_000_000] + b"!" + data[1_000_001:]
                span = self.headers.get("Range")
                if span:
                    start, end = map(int, span.removeprefix("bytes=").split("-"))
                    data = data[start:end + 1]
                self.send_response(206 if span else 200)
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.client = public.Archive("http://127.0.0.1:%d" % self.server.server_port)


def get(folder, book, archive, kind="pdf", stop=None, emit=None, peers=()):
    folder.mkdir(exist_ok=True)
    events = []

    def note(event, **details):
        events.append(dict(event=event, **details))
        if emit:
            emit(event, **details)

    public.fetch(book, kind, folder, stop or Never(), note, archive.client, False, [], peers)
    return events[-1]


def fails(reason, *args, **options):
    try:
        get(*args, **options)
    except public.Failed as error:
        assert str(error) == reason, f"{error}, expected {reason}"
    else:
        raise AssertionError("expected " + reason)


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


with tempfile.TemporaryDirectory(prefix="pa-public-") as home:
    home = Path(home).resolve()
    source = home / "source"
    raw, btih = make(source)
    book = {"id": ITEM, "btih": btih}
    pdf, text = (source / ITEM / f"{ITEM}{end}" for end in (".pdf", "_djvu.txt"))
    ok = FakeArchive(source, raw)

    # The archive alone, then a second format in the same folder.
    first = home / "first"
    done = get(first, book, ok)
    assert done["path"] == f"{ITEM}/{ITEM}.pdf" and done["sha256"] == digest(pdf) == digest(first / done["path"])
    assert done["bytes"] == pdf.stat().st_size and done["readers"] == 0
    again = get(first, book, ok, "text")
    assert again["sha256"] == digest(text) and digest(first / done["path"]) == digest(pdf)
    print("Archive only · PDF, then text in the same folder")

    # Another reader alone: the archive is gone, so even the file list comes from them.
    down = FakeArchive(source, raw, "down")
    ready = threading.Event()
    seeding, shared = After(None), {}

    def note(event, **details):
        shared.update(details, event=event)
        if event == "seeding":
            ready.set()

    def seed():
        public.share(book, ["pdf", "text"], first, seeding, note, False, [])

    sharer = threading.Thread(target=seed, daemon=True)
    sharer.start()
    assert ready.wait(10)
    peers = [("127.0.0.1", shared["port"])]
    done = get(home / "second", book, down, peers=peers)
    assert done["archive"] == 0 and done["readers"] >= done["bytes"] and done["sha256"] == digest(pdf)
    print("Reader only · archive offline ·", done["readers"], "bytes from the reader")

    other = home / "rebuilt"
    make(other, pdf=False)
    newer = pack(other)[0]
    rebuilt = FakeArchive(source, newer)
    done = get(home / "third", book, rebuilt, "text", peers=peers)
    assert done["sha256"] == digest(text)
    print("Archive rebuilt the item · the version in the catalogue came from a reader")
    seeding.seen = True
    sharer.join(10)
    assert shared["event"] == "complete" and shared["uploaded"] >= pdf.stat().st_size

    with ThreadPoolExecutor(9) as pool:
        # Everything that must fail, at once. Each keeps its own folder.
        bare, bare_id = make(home / "bare", pdf=False)
        moved, moved_id = make(home / "moved", name="another00name")
        cancel = After("found")
        cases = {
            "changed, new torrent": pool.submit(fails, "changed", home / "f1", book, rebuilt),
            "changed, altered file": pool.submit(fails, "changed", home / "f2", book, FakeArchive(source, raw, "altered")),
            "gone": pool.submit(fails, "gone", home / "f3", book, FakeArchive(source, raw, "gone")),
            "gone, files only": pool.submit(fails, "gone", home / "f4", book, FakeArchive(source, raw, "no-files")),
            "network": pool.submit(fails, "network", home / "f5", book, down),
            "sent to another site": pool.submit(fails, "network", home / "f6", book, FakeArchive(source, raw, "elsewhere")),
            "no such format": pool.submit(fails, "format", home / "f7", {"id": ITEM, "btih": bare_id}, FakeArchive(home / "bare", bare)),
            "another item": pool.submit(fails, "integrity", home / "f8", {"id": ITEM, "btih": moved_id}, FakeArchive(home / "moved", moved)),
            "cancelled": pool.submit(fails, "cancelled", home / "f9", book, FakeArchive(source, raw), stop=cancel, emit=cancel.emit),
        }
        for name, case in cases.items():
            case.result(40)
            print("Refused ·", name)

    # Jobs from outside the contract never start.
    for change in [{"action": "delete"}, {"kinds": ["exe"]}, {"kinds": []}, {"kinds": ["pdf", "text"]}, {"trackers": ["http://example.org"]}, {"trackers": "wss://a.org"},
                   {"book": {"id": "../x", "btih": btih}}, {"book": {"id": ITEM, "btih": "zz"}}, {"path": "/etc"}]:
        job = {"action": "fetch", "book": book, "kinds": ["pdf"], "trackers": [], **change}
        ran = subprocess.run([sys.executable, "-IBS", str(NATIVE / "public.py")], input=json.dumps(job) + "\n",
                             capture_output=True, text=True, cwd=home, timeout=20)
        assert ran.returncode == 1 and json.loads(ran.stdout)["event"] == "error", ran.stdout + ran.stderr
print("PASS · public download worker · stand-in archive · nothing left this Mac")
