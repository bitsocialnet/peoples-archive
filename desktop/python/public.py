"""One job on the public BitTorrent network: get or share one file of one book.

A list names a torrent by its v1 ID. Most are items at the Internet Archive,
whose files have known names. For any other torrent, the list says which file it
means. Two things can supply it, and both are checked against that ID:

  readers    DHT and the archive's trackers, for the file list and the pieces,
             and WebSocket trackers for readers who use a browser
  archive    https://archive.org, for its own items, when readers do not have them

A torrent made by the archive holds every file of an item. Only the pieces of
the chosen file are fetched. The rest of a piece shared with a neighbouring
file stays in libtorrent's .parts file, so the piece can be shared again.
"""
import hashlib
import json
from pathlib import Path
import re
import select
import signal
import ssl
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlsplit
import urllib.request

sys.path.insert(0, str(Path(__file__).resolve().parent))
import libtorrent as lt

ORIGIN = "https://archive.org"
TRACKERS = ["http://bt1.archive.org:6969/announce", "http://bt2.archive.org:6969/announce"]
ROUTERS = "router.bittorrent.com:6881,dht.transmissionbt.com:6881,dht.libtorrent.org:25401"
# How the archive ends the name of each format. fileOf in src/lib/torrent.ts makes the same choice.
KINDS = {"epub": (".epub",), "pdf": (".pdf",), "text": ("_djvu.txt",), "mobi": (".mobi",), "azw3": (".azw3",),
         "djvu": (".djvu",), "cbz": (".cbz",), "cbr": (".cbr",), "fb2": (".fb2",), "daisy": ("_daisy.zip",),
         "mp3": (".mp3",), "flac": (".flac",), "ogg": (".ogg", ".oga", ".opus"), "m4a": (".m4a", ".m4b"), "wav": (".wav",),
         "mp4": (".mp4", ".m4v"), "webm": (".webm",), "ogv": (".ogv",), "mkv": (".mkv",), "avi": (".avi",),
         "jpg": (".jpg", ".jpeg"), "png": (".png",), "tiff": (".tif", ".tiff"),
         "zip": (".zip",), "targz": (".tar.gz", ".tgz"), "iso": (".iso",), "bundle": (".bundle",)}
# The archive also makes small pictures of every item.
THUMBNAIL = re.compile(r"__ia_thumb\.jpg$|_itemimage\.\w+$|_spectrogram\.png$|_thumb\.jpg$|\.thumbs/")
MAX_TORRENT = 4 * 1024 * 1024
MAX_TEXT = 64 * 1024 * 1024
BATCH = 8 * 1024 * 1024
SLICE = 2 * 1024 * 1024
HEAD_START = 3      # Seconds readers get before the archive is asked for pieces.
PATIENCE = 75       # Seconds without a new byte before giving up.
GRACE = 25          # The same, once the archive has already failed.


class Failed(Exception):
    """A reason the app can explain."""


class Stop:
    requested = False

    def stop(self, *_):
        self.requested = True

    def is_set(self):
        # The parent keeps the pipe open. Stop on EOF even if it dies abruptly.
        return self.requested or bool(select.select([sys.stdin], [], [], 0)[0])


def emit(event, **details):
    print(json.dumps(dict(event=event, **details)), flush=True)


class Archive:
    """HTTPS reads from one origin and its own storage hosts. Nothing else."""

    def __init__(self, base=ORIGIN):
        self.base = base
        self.home = urlsplit(base)
        self.stores = {}
        bundle = Path("/etc/ssl/cert.pem")
        context = ssl.create_default_context(cafile=str(bundle) if bundle.exists() else None)
        archive = self

        class Redirects(urllib.request.HTTPRedirectHandler):
            def redirect_request(self, request, fp, code, msg, headers, url):
                archive.allowed(url)
                return super().redirect_request(request, fp, code, msg, headers, url)

        self.opener = urllib.request.build_opener(
            urllib.request.ProxyHandler({}), urllib.request.HTTPSHandler(context=context), Redirects)

    def allowed(self, url):
        parts = urlsplit(url)
        host = self.home.hostname
        if parts.scheme != self.home.scheme or not (parts.hostname == host or (parts.hostname or "").endswith("." + host)):
            raise Failed("origin")

    def read(self, path, limit, start=None):
        """The whole file, or exactly `limit` bytes from `start`."""
        item, name = path.split("/", 1)
        store = self.stores.get(item)
        if store:
            try:
                return self.get(store + quote(name), limit, start)[0]
            except (OSError, Failed):
                self.stores.pop(item, None)
        data, final = self.get(f"{self.base}/download/{quote(path)}", limit, start)
        # The archive redirects each file to the host that stores the item.
        # Later reads go straight there, which saves a round trip each time.
        if final.endswith("/" + quote(name)):
            self.stores[item] = final[:-len(quote(name))]
        return data

    def get(self, url, limit, start):
        headers = {"User-Agent": "book-client/0.1", "Accept-Encoding": "identity"}
        if start is not None:
            headers["Range"] = f"bytes={start}-{start + limit - 1}"
        request = urllib.request.Request(url, headers=headers)
        with self.opener.open(request, timeout=30) as reply:
            data = reply.read(limit + 1)
            partial, final = reply.status == 206, reply.url
        if start is None:
            if len(data) > limit:
                raise Failed("origin")
            return data, final
        if not partial and start:
            raise Failed("origin")
        if len(data) < limit:
            raise Failed("origin")
        return data[:limit], final


def parse(raw, book):
    """Accept only the torrent that the catalogue names, laid out as one item."""
    try:
        params = lt.load_torrent_buffer(raw, {"max_buffer_size": MAX_TORRENT, "max_pieces": 0x40000})
        info = params.ti
    except (RuntimeError, ValueError, TypeError):
        raise Failed("integrity")
    if str(info.info_hashes().v1) != book["btih"]:
        raise Failed("changed")
    if not 1 <= info.num_files() <= 20000 or not is_other(book) and info.name() != book["id"]:
        raise Failed("integrity")
    return info


def is_other(book):
    """A torrent that the archive did not make. A list names it by its torrent ID."""
    return book["id"].split(".")[0] == book["btih"]


def layout(info):
    files = info.layout()
    return [(i, files.file_path(i), files.file_offset(i), files.file_size(i),
             bool(files.file_flags(i) & lt.file_flags_t.flag_pad_file)) for i in range(files.num_files())]


def choose(info, book, kind, path=None):
    """The file with a format. `path` is the one that the list names."""
    files = [f for f in layout(info) if f[3] and not f[4]]
    if is_other(book):
        named = [f for f in files if f[1] == path]
    else:
        endings, item = KINDS[kind], book["id"]
        # Gutenberg's own books keep Gutenberg's file names.
        typed = kind == "text" and re.search(r"\d{5}gut$", item)
        if typed:
            endings = (".txt",)
        named = [f for f in files if f[1].lower().endswith(endings) and not THUMBNAIL.search(f[1]) and not re.search(r"_(encrypted|lcp)\.\w+$", f[1])
                 and not (typed and f[1].count("/") > 1)]
        rank = lambda path: 0 if path.endswith("-0.txt") else 1 if path.endswith("-8.txt") else 2
        named.sort(key=lambda f: (rank(f[1]), -f[3]) if typed else (f[1].lower() not in {f"{item}/{item}{end}".lower() for end in endings}, bool(re.search(r"_(bw|text)\.pdf$", f[1])), -f[3]))
    if not named:
        raise Failed("format")
    if kind == "text" and named[0][3] > MAX_TEXT:
        raise Failed("size")
    return named[0]


def session(public, share=False):
    category = lt.alert.category_t
    return lt.session({
        # Browsers connect over WebRTC, which needs this Mac's public address.
        **({} if public else {"webtorrent_stun_server": ""}),
        "listen_interfaces": "0.0.0.0:0,[::]:0" if public else "127.0.0.1:0",
        "enable_dht": public, "dht_bootstrap_nodes": ROUTERS if public else "",
        "enable_lsd": False, "enable_upnp": public and share, "enable_natpmp": public and share,
        "user_agent": "libtorrent/" + lt.__version__, "announce_to_all_trackers": True,
        "alert_mask": int(category.storage_notification | category.error_notification | category.status_notification),
    })


def params_for(folder, trackers, share=False):
    params = lt.add_torrent_params()
    params.save_path = str(folder)
    params.trackers = list(trackers)
    flags = lt.torrent_flags
    params.flags &= ~(flags.paused | flags.auto_managed)
    params.flags |= flags.override_trackers | flags.override_web_seeds | flags.default_dont_download
    if not share:
        params.flags |= flags.disable_lsd
    return params


class LookAround:
    """Finds people without a tracker. libtorrent looks once, as soon as it gets a torrent, but it has not joined the
    network by then, and it only looks again after a quarter of an hour."""
    def __init__(self, handle):
        self.handle, self.wait = handle, 2
        self.next = time.monotonic() + self.wait

    def again(self, peers):
        now = time.monotonic()
        if now < self.next or (peers and self.wait > 30):
            return
        self.handle.force_dht_announce()
        self.wait = min(self.wait * 2, 60)
        self.next = now + self.wait


def find_metadata(book, folder, archive, stop, public, trackers, peers=()):
    """The torrent's file list, from the archive or from a reader who has it."""
    saved = folder / "metadata.torrent"
    if saved.exists() and saved.stat().st_size <= MAX_TORRENT:
        try:
            return parse(saved.read_bytes(), book), "local"
        except Failed:
            saved.unlink()
    answer = {}

    def ask():
        try:
            answer["raw"] = archive.read(f"{book['id']}/{book['id']}_archive.torrent", MAX_TORRENT)
        except HTTPError as error:
            answer["error"] = "gone" if error.code in (403, 404) else "network"
        except (OSError, Failed):
            answer["error"] = "network"

    if archive:
        threading.Thread(target=ask, daemon=True).start()
    ses = session(public)
    params = params_for(folder, trackers)
    params.info_hashes = lt.info_hash_t(lt.sha1_hash(bytes.fromhex(book["btih"])))
    handle = ses.add_torrent(params)
    for peer in peers:
        handle.connect_peer(peer)
    around = LookAround(handle)
    expires = time.monotonic() + PATIENCE
    problem = None
    try:
        while time.monotonic() < expires:
            if stop.is_set():
                raise Failed("cancelled")
            if "raw" in answer:
                raw = answer.pop("raw")
                try:
                    info = parse(raw, book)
                    saved.write_bytes(raw)
                    return info, "archive"
                except Failed as error:
                    # The archive rebuilt this item. Only readers can have the old version.
                    problem = str(error)
                    expires = min(expires, time.monotonic() + GRACE)
            if "error" in answer:
                problem = answer.pop("error")
                expires = min(expires, time.monotonic() + GRACE)
            status = handle.status()
            around.again(status.num_peers)
            if status.has_metadata:
                info = handle.torrent_file()
                raw = lt.bencode({b"info": lt.bdecode(info.info_section())})
                info = parse(raw, book)
                saved.write_bytes(raw)
                return info, "readers"
            time.sleep(.05)
        raise Failed(problem or "timeout")
    finally:
        ses.pause()
        ses.remove_torrent(handle)


class Pieces(threading.Thread):
    """Fill the pieces readers have not supplied, in order, from the archive."""

    def __init__(self, info, wanted, archive, missing, deliver):
        super().__init__(daemon=True)
        self.info, self.wanted, self.archive = info, wanted, archive
        self.missing, self.deliver = missing, deliver
        self.files = layout(info)
        self.stopping = threading.Event()
        self.problem = None
        self.bytes = 0
        self.lock = threading.Lock()

    def span(self, start, end, pool):
        """Bytes start to end of the torrent, from every file that overlaps them."""
        parts = []
        for _, path, offset, size, pad in self.files:
            low, high = max(start, offset), min(end, offset + size)
            while low < high:
                stop = min(high, low + SLICE)
                parts.append((path, low - offset, stop - low, pad))
                low = stop

        def part(entry):
            path, begin, length, pad = entry
            data = bytes(length) if pad else self.archive.read(path, length, begin)
            with self.lock:
                self.bytes += length
            return data

        return b"".join(pool.map(part, parts))

    def run(self):
        with ThreadPoolExecutor(4) as pool:
            self.fill(pool)

    def fill(self, pool):
        length = self.info.piece_length()
        failures = 0
        # libtorrent needs a moment to store a piece. Until then it still calls it missing.
        delivered = set()
        while not self.stopping.is_set():
            batch = []
            for piece in self.wanted:
                if piece not in delivered and self.missing(piece):
                    if batch and (piece != batch[-1] + 1 or (len(batch) + 1) * length > BATCH):
                        break
                    batch.append(piece)
                elif batch:
                    break
            if not batch:
                return
            start = batch[0] * length
            end = min((batch[-1] + 1) * length, self.info.total_size())
            before = self.bytes
            try:
                data = self.span(start, end, pool)
            except (URLError, OSError, Failed) as error:
                failures += 1
                self.bytes = before
                self.problem = "gone" if getattr(error, "code", 0) in (403, 404) else "network"
                if failures == 4 or self.problem == "gone":
                    return
                self.stopping.wait(2 ** failures)
                continue
            failures = 0
            self.problem = None
            for i, piece in enumerate(batch):
                chunk = data[i * length:(i + 1) * length]
                if hashlib.sha1(chunk).digest() != self.info.hash_for_piece(piece):
                    # The archive's copy no longer matches this torrent.
                    self.problem = "changed"
                    return
                self.deliver(piece, chunk)
                delivered.add(piece)


def looks_right(path, kind):
    """The same rules as looksRight in src/lib/formats.ts."""
    with path.open("rb") as stream:
        head = stream.read(4096)
    if kind == "pdf":
        return b"%PDF-" in head[:1024]
    if kind in ("epub", "cbz", "daisy"):
        return head.startswith(b"PK\3\4")
    if kind == "cbr":
        return head.startswith((b"PK\3\4", b"Rar!\x1a\7"))
    if kind in ("mobi", "azw3"):
        return head[60:68] == b"BOOKMOBI"
    if kind == "djvu":
        return head.startswith(b"AT&TFORM")
    if kind == "mp3":
        # Some start with a little silence. Then comes a frame, which begins with eleven ones.
        frame = head.lstrip(b"\0")
        with path.open("rb") as stream:
            stream.seek(len(head))
            while len(frame) < 2 and (more := stream.read(65536)):
                frame = (frame + more).lstrip(b"\0")
        return head.startswith(b"ID3") or (len(frame) > 1 and frame[0] == 0xFF and frame[1] & 0xE0 == 0xE0)
    if kind == "flac":
        return head.startswith((b"fLaC", b"ID3"))
    if kind in ("ogg", "ogv"):
        return head.startswith(b"OggS")
    if kind in ("wav", "avi"):
        return head.startswith(b"RIFF") and head[8:12] == (b"WAVE" if kind == "wav" else b"AVI ")
    if kind in ("m4a", "mp4"):
        return head[4:8] in (b"ftyp", b"moov", b"mdat", b"free", b"skip", b"wide")
    if kind in ("webm", "mkv"):
        return head.startswith(b"\x1a\x45\xdf\xa3")
    if kind == "jpg":
        return head.startswith(b"\xff\xd8\xff")
    if kind == "png":
        return head.startswith(b"\x89PNG")
    if kind == "tiff":
        return head.startswith((b"II*\0", b"MM\0*"))
    # An empty one has only its end.
    if kind == "zip":
        return head.startswith((b"PK\3\4", b"PK\5\6"))
    if kind == "targz":
        return head.startswith(b"\x1f\x8b")
    # A disc image starts with 32 KB that can hold anything.
    if kind == "iso":
        return True
    if kind == "bundle":
        return re.match(rb"# v\d git bundle\n", head) is not None
    return b"\0" not in head


def check_written(ses, handle, info, path, offset, size, wanted):
    """SHA-256 of the file on disk, once every piece of it there is correct.

    libtorrent reports a piece as done before its bytes reach the file. Pieces
    inside the file are hashed from disk. The first and last can belong partly
    to other files, so those are checked in memory and compared with the disk.
    """
    handle.flush_cache()
    length = info.piece_length()
    shared = {}
    expected = [p for p in {wanted[0], wanted[-1]}
                if p * length < offset or min((p + 1) * length, info.total_size()) > offset + size]
    for piece in expected:
        handle.read_piece(piece)
    expires = time.monotonic() + 30

    def correct(stream):
        digest = hashlib.sha256()
        for piece in wanted:
            low = max(piece * length, offset)
            high = min((piece + 1) * length, offset + size)
            data = stream.read(high - low)
            if piece in shared:
                if data != shared[piece][low - piece * length:high - piece * length]:
                    return None
            elif hashlib.sha1(data).digest() != info.hash_for_piece(piece):
                return None
            digest.update(data)
        return None if stream.read(1) else digest.hexdigest()

    while time.monotonic() < expires:
        for alert in ses.pop_alerts():
            if isinstance(alert, (lt.file_error_alert, lt.torrent_error_alert)):
                raise Failed("disk")
            if isinstance(alert, lt.read_piece_alert) and alert.piece in expected:
                data = bytes(alert.buffer)
                if hashlib.sha1(data).digest() != info.hash_for_piece(alert.piece):
                    raise Failed("disk")
                shared[alert.piece] = data
        if len(shared) == len(expected) and path.is_file() and not path.is_symlink():
            with path.open("rb") as stream:
                digest = correct(stream)
            if digest:
                return digest
        time.sleep(.1)
    raise Failed("disk")


def fetch(book, kind, folder, stop, emit=emit, archive=None, public=True, trackers=TRACKERS, peers=(), path=None):
    archive = None if is_other(book) else archive or Archive()
    emit("connecting")
    info, found = find_metadata(book, folder, archive, stop, public, trackers, peers)
    index, path, offset, size, _ = choose(info, book, kind, path)
    emit("found", bytes=size, by=found)
    ses = session(public)
    params = params_for(folder, trackers)
    params.ti = info
    handle = ses.add_torrent(params)
    handle.prioritize_files([4 if i == index else 0 for i in range(info.num_files())])
    for peer in peers:
        handle.connect_peer(peer)
    wanted = list(range(offset // info.piece_length(), (offset + size - 1) // info.piece_length() + 1))
    checking = (lt.torrent_status.checking_files, lt.torrent_status.checking_resume_data)
    filler = None
    around = LookAround(handle)
    started = moved = shown = time.monotonic()
    done = -1
    try:
        while True:
            if stop.is_set():
                raise Failed("cancelled")
            for alert in ses.pop_alerts():
                if isinstance(alert, (lt.file_error_alert, lt.torrent_error_alert)):
                    raise Failed("disk")
            status = handle.status()
            if status.errc.value():
                raise Failed("disk")
            now = time.monotonic()
            if status.state in checking:
                moved = started = now
                time.sleep(.05)
                continue
            around.again(status.num_peers)
            have = max(status.total_wanted_done, filler.bytes if filler else 0)
            if have != done:
                done, moved = have, now
            if all(handle.have_piece(p) for p in wanted):
                break
            if archive and not filler and now - started > HEAD_START and now - moved > 1:
                filler = Pieces(info, wanted, archive, lambda p: not handle.have_piece(p),
                                lambda p, data: handle.add_piece(p, data, lt.add_piece_flags_t.overwrite_existing))
                filler.start()
            if filler and not filler.is_alive() and not status.num_peers and now - moved > GRACE:
                raise Failed(filler.problem or "timeout")
            if now - moved > PATIENCE:
                raise Failed(filler and filler.problem or "timeout")
            if now - shown > .4:
                shown = now
                emit("progress", done=min(done, status.total_wanted), total=status.total_wanted, readers=status.num_peers)
            time.sleep(.05)
        from_archive = min(filler.bytes if filler else 0, status.total_wanted)
        from_readers = handle.status().total_payload_download
        target = folder / path
        digest = check_written(ses, handle, info, target, offset, size, wanted)
        if not looks_right(target, kind):
            raise Failed("integrity")
        emit("complete", path=path, bytes=size, sha256=digest, archive=from_archive, readers=from_readers)
    finally:
        if filler:
            filler.stopping.set()
        if handle:
            ses.pause()
            ses.remove_torrent(handle)


def share(book, files, folder, stop, emit=emit, public=True, trackers=TRACKERS):
    """Seed the files already on disk until the app says stop. `files` is a path, or None, for each format."""
    info = parse((folder / "metadata.torrent").read_bytes(), book)
    chosen = {choose(info, book, kind, path)[0] for kind, path in files.items()}
    ses = session(public, share=True)
    params = params_for(folder, trackers, share=True)
    params.ti = info
    handle = ses.add_torrent(params)
    handle.prioritize_files([4 if i in chosen else 0 for i in range(info.num_files())])
    around = LookAround(handle)
    ready = shown = 0
    try:
        while not stop.is_set():
            for alert in ses.pop_alerts():
                if isinstance(alert, (lt.file_error_alert, lt.torrent_error_alert)):
                    raise Failed("disk")
            status = handle.status()
            if not ready and status.is_finished:
                ready = ses.listen_port()
                emit("seeding", port=ready)
            around.again(status.num_peers)
            now = time.monotonic()
            if ready and now - shown > 1:
                shown = now
                emit("sharing", uploaded=status.total_payload_upload, readers=status.num_peers)
            time.sleep(.1)
        emit("complete", uploaded=handle.status().total_payload_upload)
    finally:
        ses.pause()
        ses.remove_torrent(handle)


def check_job(job):
    book, files, trackers = job["book"], job.get("files"), job.get("trackers")
    if (set(job) != {"action", "book", "files", "trackers"} or set(book) != {"id", "btih"}
            or job["action"] not in ("fetch", "share", "look")
            or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,99}", book["id"]) or ".." in book["id"]
            or not re.fullmatch(r"[a-f0-9]{40}", book["btih"])
            or not isinstance(files, dict) or bool(files) == (job["action"] == "look") or any(kind not in KINDS for kind in files)
            or not all(isinstance(path, str) and len(path) <= 600 if is_other(book) else path is None for path in files.values())
            or (job["action"] == "fetch" and len(files) != 1)
            or not isinstance(trackers, list) or len(trackers) > 8
            or not all(isinstance(url, str) and re.fullmatch(r"wss://[a-z0-9.-]+(:\d+)?(/[\w/-]*)?", url) for url in trackers)):
        raise Failed("integrity")
    return book


if __name__ == "__main__":
    stopper = Stop()
    signal.signal(signal.SIGTERM, stopper.stop)
    signal.signal(signal.SIGINT, stopper.stop)
    try:
        job = json.loads(sys.stdin.buffer.readline(32768))
        target = check_job(job)
        here = Path.cwd().resolve()
        # The archive's trackers only know its own items.
        named = job["trackers"] if is_other(target) else TRACKERS + job["trackers"]
        if job["action"] == "fetch":
            [(kind, wanted)] = job["files"].items()
            fetch(target, kind, here, stopper, trackers=named, path=wanted)
        elif job["action"] == "look":
            # A magnet link only has the ID. This leaves the file list in metadata.torrent.
            find_metadata(target, here, None, stopper, True, named)
            emit("complete")
        else:
            share(target, job["files"], here, stopper, trackers=named)
    except Failed as error:
        emit("error", reason=str(error))
        sys.exit(1)
    except Exception as error:
        emit("error", reason="worker", detail=type(error).__name__)
        sys.exit(1)
