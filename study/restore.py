"""Measure a disposable SQLite search index and test replacement, restart and rollback."""
from contextlib import closing
from hashlib import sha256
import json
from pathlib import Path
import sqlite3
import sys
import tempfile
import time


def install(path, payload, expected_digest, expected_count):
    # The caller supplies the expected identity. No remote or executable database input.
    if sha256(payload).hexdigest() != expected_digest:
        raise ValueError("digest mismatch")
    with closing(sqlite3.connect(path)) as db, db:
        db.execute("BEGIN")
        db.execute("DROP TABLE IF EXISTS books")
        db.execute("CREATE VIRTUAL TABLE books USING fts5(title, author, lang UNINDEXED, kind UNINDEXED)")
        db.executemany("INSERT INTO books(rowid,title,author,lang,kind) VALUES (?,?,?,?,?)", json.loads(payload))
        if db.execute("SELECT COUNT(*) FROM books").fetchone()[0] != expected_count:
            raise ValueError("count mismatch")


def query(path):
    # A fresh read-only connection has no reference to the source HTML or the curator.
    with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)) as db:
        result = db.execute(
            "SELECT rowid,title FROM books WHERE books MATCH ? AND lang='en' AND kind='Text' ORDER BY rowid",
            ("title:frankenstein AND author:shelley",),
        ).fetchall()
    assert [row[0] for row in result] == [84, 41445, 42324]
    assert len({row[1] for row in result}) == 1
    return result


if __name__ == "__main__":
    page = Path(sys.argv[1] if len(sys.argv) > 1 else "study/index.html")
    payload = page.read_bytes().split(b'<script id="catalogue" type="application/json">')[1].split(b"</script>")[0]
    digest, count = sha256(payload).hexdigest(), len(json.loads(payload))
    with tempfile.TemporaryDirectory() as work:
        path = Path(work).resolve() / "catalogue.sqlite"
        start = time.perf_counter()
        install(path, payload, digest, count)
        print(sqlite3.sqlite_version, count, "records in", path.stat().st_size, "bytes,", round(time.perf_counter() - start, 3), "s")
        expected = query(path)
        # The second trial fails *inside* the transaction, after replacing all the old rows.
        for incoming, expected_hash, size, error in [
            (payload[:-1], digest, count, "digest mismatch"),
            (b"[]", sha256(b"[]").hexdigest(), 1, "count mismatch"),
        ]:
            try:
                install(path, incoming, expected_hash, size)
            except ValueError as exc:
                assert str(exc) == error
            else:
                raise AssertionError("Invalid replacement succeeded")
            assert query(path) == expected
        print("PASS reopened read-only after both failed imports.", expected)
