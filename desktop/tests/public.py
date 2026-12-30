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


def get(folder, book, archive, kind="pdf", stop=None, emit=None, peers=(), path=None):
    folder.mkdir(exist_ok=True)
    events = []

    def note(event, **details):
        events.append(dict(event=event, **details))
        if emit:
            emit(event, **details)

    public.fetch(book, kind, folder, stop or Never(), note, archive.client, False, [], peers, path)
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
        public.share(book, {"pdf": None, "text": None}, first, seeding, note, False, [])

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

    # A torrent that somebody else made holds two books. The list says where each file is, and the archive is never asked.
    comics = home / "elsewhere" / "Comics"
    comics.mkdir(parents=True)
    noise = random.Random(9)
    (comics / "Krazy Kat.cbr").write_bytes(b"Rar!\x1a\x07\x00" + noise.randbytes(300_000))
    (comics / "Little Nemo.cbz").write_bytes(b"PK\3\4" + noise.randbytes(400_000))
    (comics / "Little Nemo.djvu").write_bytes(b"not what its name says" + noise.randbytes(40_000))
    raw_comics, comics_id = pack(home / "elsewhere", "Comics")
    (home / "elsewhere" / "metadata.torrent").write_bytes(raw_comics)
    nemo = {"id": comics_id + ".2", "btih": comics_id}
    place = "Comics/Little Nemo.cbz"
    ready.clear()
    seeding, shared = After(None), {}
    owner = threading.Thread(target=public.share, args=(nemo, {"cbz": place, "djvu": "Comics/Little Nemo.djvu"}, home / "elsewhere", seeding, note, False, []), daemon=True)
    owner.start()
    assert ready.wait(10)
    peers, asked = [("127.0.0.1", shared["port"])], ok.requests
    done = get(home / "comic", nemo, ok, "cbz", peers=peers, path=place)
    assert done["path"] == place and done["sha256"] == digest(comics / "Little Nemo.cbz") and not done["archive"]
    fails("integrity", home / "wrong", nemo, ok, "djvu", peers=peers, path="Comics/Little Nemo.djvu")
    fails("format", home / "absent", nemo, ok, "cbz", peers=peers, path="Comics/Other.cbz")
    fails("timeout", home / "alone", nemo, ok, "cbz", path=place)
    # A magnet link has nothing but the ID. The file list comes from its owner.
    link = {"id": comics_id, "btih": comics_id}
    (home / "magnet").mkdir()
    info, found = public.find_metadata(link, home / "magnet", None, Never(), False, [], peers)
    assert found == "readers" and info.num_files() == 3
    assert public.parse((home / "magnet" / "metadata.torrent").read_bytes(), link).name() == "Comics"
    job = {"action": "look", "book": link, "files": {}, "trackers": ["wss://tracker.example"]}
    assert public.check_job(job) == link
    for wrong in (job | {"files": {"cbz": place}}, job | {"action": "fetch"}, job | {"book": {"id": comics_id, "btih": "x"}}):
        try:
            public.check_job(wrong)
        except public.Failed:
            continue
        raise AssertionError("took a wrong job")
    assert ok.requests == asked
    seeding.seen = True
    owner.join(10)
    print("Magnet link · the file list came from its owner")
    print("Somebody else's torrent · from its owner alone · archive never asked")

    # What each format starts with, and which of the archive's files is meant.
    starts = {"epub": b"PK\3\4", "pdf": b"%PDF-1.7", "text": b"Once", "mobi": bytes(60) + b"BOOKMOBI", "azw3": bytes(60) + b"BOOKMOBI",
              "djvu": b"AT&TFORM", "cbz": b"PK\3\4", "cbr": b"Rar!\x1a\x07", "fb2": b"<?xml", "daisy": b"PK\3\4",
              "mp3": b"ID3", "flac": b"fLaC", "ogg": b"OggS", "m4a": b"\0\0\0\x20ftypM4A ", "wav": b"RIFF\0\0\0\0WAVE",
              "mp4": b"\0\0\0\x20ftypisom", "webm": b"\x1a\x45\xdf\xa3", "ogv": b"OggS", "mkv": b"\x1a\x45\xdf\xa3", "avi": b"RIFF\0\0\0\0AVI ",
              "jpg": b"\xff\xd8\xff", "png": b"\x89PNG\r\n\x1a\n", "tiff": b"II*\0",
              "zip": b"PK\3\4", "targz": b"\x1f\x8b", "iso": bytes(32769) + b"CD001", "bundle": b"# v2 git bundle\n"}
    assert starts.keys() == public.KINDS.keys()
    sample = home / "sample"
    for kind, start in starts.items():
        sample.write_bytes(start + b" and more")
        assert public.looks_right(sample, kind), kind
        sample.write_bytes(b"\0" + start)
        assert kind in ("pdf", "iso") or not public.looks_right(sample, kind), kind
    # A recording can start with silence, and an empty zip file has only its end.
    for kind, data, right in (("mp3", bytes(4095) + b"\xff\xfb\x90", True), ("mp3", bytes(200_000) + b"\xff\xfb\x90", True),
                              ("mp3", bytes(200_000) + b"no", False), ("mp3", bytes(200_000), False), ("zip", b"PK\5\6" + bytes(18), True)):
        sample.write_bytes(data)
        assert public.looks_right(sample, kind) == right, (kind, len(data))
    many = home / "many" / ITEM
    many.mkdir(parents=True)
    for name, size in {".epub": 40, "_lcp.epub": 90, "_encrypted.pdf": 90, "_bw.pdf": 80, "_text.pdf": 80, "_scan.pdf": 30, "_daisy.zip": 20}.items():
        (many / (ITEM + name)).write_bytes(b"x" * size)
    several = lt.torrent_info(lt.bdecode(pack(home / "many")[0]))
    named = {"id": ITEM, "btih": "0" * 40}
    assert [public.choose(several, named, kind)[1].removeprefix(f"{ITEM}/{ITEM}") for kind in ("epub", "pdf", "daisy")] == [".epub", "_scan.pdf", "_daisy.zip"]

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
    fine = {"action": "fetch", "book": book, "files": {"pdf": None}, "trackers": []}
    assert public.check_job(fine) and public.check_job({**fine, "book": nemo, "files": {"cbz": place}})
    for change in [{"action": "delete"}, {"files": {"exe": None}}, {"files": {}}, {"files": ["pdf"]}, {"files": {"pdf": None, "text": None}}, {"files": {"pdf": place}},
                   {"book": nemo}, {"trackers": ["http://example.org"]}, {"trackers": "wss://a.org"},
                   {"book": {"id": "../x", "btih": btih}}, {"book": {"id": ITEM, "btih": "zz"}}, {"path": "/etc"}]:
        job = {**fine, **change}
        ran = subprocess.run([sys.executable, "-IBS", str(NATIVE / "public.py")], input=json.dumps(job) + "\n",
                             capture_output=True, text=True, cwd=home, timeout=20)
        assert ran.returncode == 1 and json.loads(ran.stdout)["event"] == "error", ran.stdout + ran.stderr
print("PASS · public download worker · stand-in archive · nothing left this Mac")
