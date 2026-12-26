"""Replay the preserved decision without Node, Kubo, a VM, network or signing keys."""
import argparse
from contextlib import closing
import json
from pathlib import Path
import sqlite3
import tempfile

from reader import compact, digest, install, open_work, require, snapshot

EXAMPLE = Path(__file__).resolve().parent / "example"
FINAL = "0664dd17f79e356104621ef990e5954017364ca18d44e7fcc45ec92702576a56"


def check_copies(editions, books):
    verified = 0
    for pg, edition in editions.items():
        try:
            data = (books / f"{pg}.txt").read_bytes()
            open_work(edition, data)
        except FileNotFoundError:
            print(f"Missing #{pg}     citation only")
        except ValueError as exc:
            print(f"Refused #{pg}     {exc}")
        else:
            verified += 1
            print(f"Verified #{pg}    {len(data):,} bytes")
    print(f"Readable copies    {verified}/{len(editions)}")
    return verified == len(editions)


def search(path):
    with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)) as db:
        return db.execute("""SELECT -source_id, year FROM books WHERE id IN
                           (SELECT rowid FROM words WHERE words MATCH 'Frankenstein') ORDER BY year""").fetchall()


def check(books):
    full = (EXAMPLE / "history.json").read_bytes()
    base = compact(json.loads(full)[:2]).encode()
    choices = json.loads((EXAMPLE / "reader-choice.json").read_bytes())
    # In production the decision has to come from a source the reader already trusts.
    successor = choices["follow"].pop(choices["checkpoint"])
    with tempfile.TemporaryDirectory() as temp:
        db = Path(temp) / "swarmholler.db"
        _, prior = install(db, base, choices)
        require(prior == choices["checkpoint"], "wrong original checkpoint")
        try:
            install(db, full, choices)
        except ValueError as exc:
            require("approval" in str(exc), "unexpected failure")
        else:
            raise RuntimeError("unapproved update accepted")
        require(search(db) == [(41445, "1818")], "unapproved edition leaked into results")
        print("Before approval    Frankenstein 1818 only")
        choices["follow"][prior] = successor
        editions, head = install(db, full, choices)
        require(head == FINAL, "unexpected final release")
        require(search(db) == [(41445, "1818"), (42324, "1831")], "missing editions")
        print("After approval     Frankenstein 1818 and 1831")
        published = (EXAMPLE / "editions.jsonl").read_bytes()
        require(snapshot(editions.values()) == published, "different data supplied to Vellum")
        print("Signed catalogue  ", digest(published))
        print("PASS  signed history", head)
        if books is None:
            print("Catalogue only. No book availability tested.")
            return True
        complete = check_copies(editions, books)
        require(search(db) == [(41445, "1818"), (42324, "1831")], "lost citation")
        return complete


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--books", type=Path, help="directory of intact, separately held Gutenberg texts")
    if not check(parser.parse_args().books):
        raise SystemExit("Incomplete collection. Both edition records are still searchable.")
