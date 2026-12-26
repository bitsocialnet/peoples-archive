"""Independent, offline Python reader for the small PKC handoff experiment."""
import base64
from contextlib import closing
import hashlib
import json
import re
import sqlite3

import base58
import cbor2
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

SCHEMA = "peoples-archive/experiment/2"
COLLECTION = "reading-room"
FIELDS = {"communityPublicKey", "timestamp", "protocolVersion", "title", "content"}
MAX_HISTORY = 2 * 1024 * 1024


def digest(data):
    return hashlib.sha256(data).hexdigest()


def compact(obj):
    return json.dumps(obj, separators=(",", ":"), ensure_ascii=False, sort_keys=True, allow_nan=False)


def snapshot(rows):
    # The committed bytes are a directly importable UTF-8 JSON Lines file.
    return b"".join(compact(row).encode() + b"\n" for row in rows)


def require(ok, message):
    if not ok:
        raise ValueError(message)


def parse(text):
    def unique(pairs):
        obj = dict(pairs)
        require(len(obj) == len(pairs), "duplicate JSON field")
        return obj
    return json.loads(text, object_pairs_hook=unique)


def decode(value, length):
    data = base64.b64decode(value + "=" * (-len(value) % 4), validate=True)
    require(len(data) == length and base64.b64encode(data).decode().rstrip("=") == value, "bad signature encoding")
    return data


def verify_record(raw):
    """Accept only the portable top-level subset produced by record.mjs."""
    require(isinstance(raw, str) and len(raw.encode()) <= 40960, "record size")
    post = parse(raw)
    require(isinstance(post, dict) and set(post) == FIELDS | {"signature", "depth"}, "post fields")
    require(compact(post) == raw and type(post["depth"]) is int and post["depth"] == 0, "post form")
    require(type(post["timestamp"]) is int and 0 <= post["timestamp"] < 2**53, "timestamp")
    require(re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", post["protocolVersion"]), "protocol version")
    sig = post["signature"]
    require(set(sig) == {"type", "publicKey", "signature", "signedPropertyNames"} and sig["type"] == "ed25519",
            "signature fields")
    names = sig["signedPropertyNames"]
    require(isinstance(names, list) and len(names) == len(FIELDS) and set(names) == FIELDS, "signature coverage")
    key = decode(sig["publicKey"], 32)
    # libp2p Ed25519 identity multihash of the protobuf public key.
    author = base58.b58encode(bytes.fromhex("002408011220") + key).decode()
    require(post["communityPublicKey"] == author, "signer mismatch")
    message = cbor2.dumps({field: post[field] for field in names}, canonical=True)
    Ed25519PublicKey.from_public_bytes(key).verify(decode(sig["signature"], 64), message)
    header = parse(post["content"])
    require(set(header) == {"schema", "collection", "sequence", "parent", "sha256", "count", "bytes"},
            "header fields")
    require(header["schema"] == SCHEMA and header["collection"] == COLLECTION, "foreign collection")
    require(all(type(header[k]) is int for k in ("sequence", "count", "bytes")), "invalid count")
    require(post["title"] == f"People’s Archive {header['sequence']}", "post title")
    return author, digest(raw.encode()), header


def check_rows(rows):
    require(isinstance(rows, list) and 1 <= len(rows) <= 100, "catalogue size")
    seen = set()
    for r in rows:
        require(set(r) == {"pg", "title", "author", "year", "cid", "sha256", "bytes"}, "edition fields")
        require(type(r["pg"]) is int and 1 <= r["pg"] < 10**9 and r["pg"] not in seen, "edition ID")
        seen.add(r["pg"])
        require(type(r["year"]) is int and 1000 <= r["year"] <= 2100, "year")
        require(type(r["bytes"]) is int and 0 < r["bytes"] <= 3_000_000, "file size")
        require(re.fullmatch("[0-9a-f]{64}", r["sha256"]), "file digest")
        require(re.fullmatch("b[a-z2-7]{40,100}", r["cid"]), "invalid CID")
        for field in ("title", "author"):
            require(isinstance(r[field], str) and 0 < len(r[field]) <= 128 and r[field].isprintable(), "text")


def verify(bundle, trust, previous=None):
    """Trust comes from the reader. A sender cannot nominate its own key."""
    require(len(bundle) <= MAX_HISTORY, "history too large")
    chain = parse(bundle.decode("utf-8"))
    require(isinstance(chain, list) and 1 <= len(chain) <= 16, "history length")
    last = writer = None
    ids, editions = [], {}
    for number, item in enumerate(chain, 1):
        require(set(item) == {"record", "rows"}, "release fields")
        author, current, header = verify_record(item["record"])
        require(header["sequence"] == number and header["parent"] == last, "broken ancestry")
        if number == 1:
            require(current == trust["root"], "unrecognized root")
        else:
            require(author == trust["follow"].get(last, writer), "new curator needs approval")
        rows = item["rows"]
        check_rows(rows)
        data = snapshot(rows)
        require(header["bytes"] == len(data) and header["sha256"] == digest(data) and
                header["count"] == len(rows), "snapshot mismatch")
        updated = {r["pg"]: r for r in rows}
        # In this small trial an old citation must remain readable after every update.
        require(all(updated.get(k) == v for k, v in editions.items()), "lost or changed edition")
        editions = updated
        last, writer = current, author
        ids.append(current)
    for pin in (trust.get("checkpoint"), previous):
        require(pin is None or pin in ids, "stale or conflicting history")
    return editions, last


def install(path, bundle, trust):
    """Make a Swarmholler DB locally. Commit the checkpoint and searchable rows together."""
    with closing(sqlite3.connect(path)) as db, db:
        db.execute("BEGIN IMMEDIATE")
        db.execute("CREATE TABLE IF NOT EXISTS accepted (head TEXT NOT NULL)")
        old = db.execute("SELECT head FROM accepted").fetchone()
        editions, head = verify(bundle, trust, old[0] if old else None)
        db.execute("DROP TABLE IF EXISTS words")
        db.execute("DROP TABLE IF EXISTS books")
        db.execute("""CREATE TABLE books(id INTEGER PRIMARY KEY, title TEXT, author TEXT, year TEXT,
                      lang TEXT, format TEXT, md5 BLOB, source_id INTEGER)""")
        db.executemany("INSERT INTO books VALUES (?, ?, ?, ?, 'en', 'txt', NULL, ?)",
                       ((r["pg"], r["title"], r["author"], str(r["year"]), -r["pg"]) for r in editions.values()))
        db.execute("""CREATE VIRTUAL TABLE words USING fts5(title, author, content='books',
                      content_rowid='id', tokenize='unicode61 remove_diacritics 2', detail=column, columnsize=0)""")
        db.execute("INSERT INTO words(words) VALUES ('rebuild')")
        db.execute("INSERT INTO words(words,rank) VALUES ('integrity-check',1)")
        db.execute("DELETE FROM accepted")
        db.execute("INSERT INTO accepted VALUES (?)", (head,))
    return editions, head


def open_work(row, data):
    require(len(data) == row["bytes"] and digest(data) == row["sha256"], "wrong book bytes")
    text = data.decode("utf-8-sig")
    require(f"[eBook #{row['pg']}]" in text[:4096], "wrong Gutenberg edition")
    return text
