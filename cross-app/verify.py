"""Check the signed records and offline exhibit without any Bitsocial checkout."""
import argparse
import json
from pathlib import Path
import re
import sys
import tempfile

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from zhicang_control import COPIES, check, match, original_posts

sys.path.insert(0, str(HERE.parent / "handoff"))
from check_example import EXAMPLE, FINAL
from reader import compact, parse, snapshot, verify


def signed_editions():
    policy = parse((EXAMPLE / "reader-choice.json").read_text())
    editions, head = verify((EXAMPLE / "history.json").read_bytes(), policy)
    check(head == FINAL, "unexpected final release")
    check(snapshot(editions.values()) == (EXAMPLE / "editions.jsonl").read_bytes(), "changed catalogue")
    for pg, (year, digest) in COPIES.items():
        check((editions[pg]["year"], editions[pg]["sha256"]) == (year, digest), "wrong edition")
    return [editions[pg] for pg in COPIES]


def early_ids(posts):
    seen = set()
    for group in parse((HERE / "example/discussion.json").read_text()):
        for thread in group["posts"]:
            for record in [thread, *thread["replies"]]:
                cid = record["cid"]
                item = posts[cid]
                check(cid not in seen and compact(item) == record["raw"], "original changed or duplicated")
                check(item["communityPublicKey"] == group["key"], "different community")
                check(item.get("parentCid", cid) == thread["cid"], "different thread")
                seen.add(cid)
    check(len(seen) == 3, "missing early contribution")
    return seen


def read_relay(path, works):
    """Reconstruct the last group without the original Indexer export or earlier messages."""
    data = parse(path.read_text())
    rows = data["records"]
    check(len(rows) == 2, "expected the new post and a response")
    with tempfile.TemporaryDirectory() as temp:
        posts = original_posts([(r["cid"], r["original"]) for r in rows], Path(temp), relay=True)
    root, = [cid for cid, item in posts.items() if item["depth"] == 0]
    answer, = [cid for cid in posts if cid != root]
    wrap, note = posts[root], posts[answer]
    original = wrap["crosspost"]
    citation = original["comment"]
    check(citation["postCid"] not in posts, "unexpected earlier thread")
    pg = match(citation)
    # Resolve each independently. Never inherit a target from the enclosing thread.
    digests = re.findall(r"(?<!\S)SHA-256 ([0-9a-f]{64})(?!\S)", note["content"])
    check(len(digests) == 1, "expected one exact file reference")
    identified, = [w for w in works if w["sha256"] == digests[0]]
    check(identified["pg"] == pg, "file and edition disagree")
    return dict(pg=pg, group=wrap["communityPublicKey"], thread=root, title=wrap["title"],
                copy=original["cid"], text=citation["content"], oldThread=citation["postCid"],
                cid=answer, content=note["content"])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    relay_path = HERE / "example/relay.json"
    parser.add_argument("--relay-only", type=Path, nargs="?", const=relay_path, metavar="PATH",
                        help="read only the last group's saved pair and the signed catalogue")
    args = parser.parse_args()
    works = signed_editions()
    relay = read_relay(args.relay_only or relay_path, works)
    if args.relay_only:
        print(json.dumps(relay, indent=2, ensure_ascii=False))
        return
    rows = parse((HERE / "example/indexer.json").read_text())["records"]
    check(len(rows) == 4, "expected four originals")
    with tempfile.TemporaryDirectory() as temp:
        posts = original_posts([(r["cid"], r["original"]) for r in rows], Path(temp))
    before = early_ids(posts)
    check(len(posts) == 4 and len({p["communityPublicKey"] for p in posts.values()}) == 2, "wrong sample")

    # Read JSON as data only. Display names, client labels and the outage timeline are lab observations.
    marker = '<script id="snapshot" type="application/json">'
    _, block = (HERE / "index.html").read_text().split(marker)
    page = parse(block.split("</script>", 1)[0])
    check(page["works"] == works, "wrong displayed catalogue")
    check(relay["copy"] in posts and posts[relay["copy"]]["content"] == relay["text"], "different original")
    check(relay["group"] not in {p["communityPublicKey"] for p in posts.values()}, "reused group")
    _, block = (HERE / "index.html").read_text().split('<script id="relay" type="application/json">')
    check(parse(block.split("</script>", 1)[0]) == relay, "wrong third group")
    expected = {}
    for cid, item in posts.items():
        parent = item.get("parentCid")
        expected[cid] = dict(pg=match(item), community=item["communityPublicKey"],
                             title=item.get("title", ""), content=item["content"], thread=parent,
                             parentPg=match(posts[parent]) if parent else None, after=cid not in before,
                             alias=item.get("pseudonymityMode") == "per-post")
    check(len(page["notes"]) == len(expected), "wrong displayed count")
    for note in page["notes"]:
        fields = expected.pop(note["cid"])
        check(all(type(note[k]) is type(v) and note[k] == v for k, v in fields.items()), "wrong displayed note")
    check(not expected, "missing note")
    print("PASS  signed catalogue, four original CIDs and signatures, three earlier wire records")
    print("PASS  displayed editions, citations, alias markers, threads and snapshot membership")
    print("PASS  third group, embedded correction and new reply independently identify #" + str(relay["pg"]))
    print("Book availability, current moderation and the outage timeline are outside this check.")


if __name__ == "__main__":
    main()
