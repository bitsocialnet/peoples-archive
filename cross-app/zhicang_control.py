"""Offline importer for the two discussion captures. No People's Archive or ModelSwarm imports."""
from base64 import b64decode
from contextlib import closing
from hashlib import sha256
from io import BytesIO
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

import cbor2
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

# Retained files identified by a reader separately from the community posts and Indexer.
COPIES = {
    41445: (1818, "85a886149fa00299886418735122ffe3948bd9c1a14d9c501047787b5067db88"),
    42324: (1831, "a94b1be5cf19ad0b9965577b86f683f8ee898bb8b0effe964bbd7421cd80abb5"),
}
URL = "https://www.gutenberg.org/ebooks/"


def check(ok, message):
    if not ok:
        raise ValueError(message)


def original_posts(rows, root, *, relay=False):
    env = {"HOME": str(root), "IPFS_PATH": str(root / "ipfs"), "PATH": os.environ["PATH"],
           "IPFS_CHECK_UPDATE": "false"}

    def ipfs(*args, data=b""):
        return subprocess.check_output(["ipfs", "--offline", *args], input=data, timeout=15, env=env)

    ipfs("init", "--empty-repo", "--profile=test")

    def verify_one(cid, item, *, embed=False):
        # Only these unedited posts, direct replies and one level of embedding.
        record = json.dumps(item, sort_keys=True, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
        actual = ipfs("add", "--only-hash", "-Q", "--cid-version=0", "-", data=record.encode()).decode().strip()
        check(cid == actual, "mismatched CID")
        sig = item["signature"]
        names = sig["signedPropertyNames"]
        fields = set(item) - {"signature", "depth", "pseudonymityMode"}
        allowed = {"communityPublicKey", "timestamp", "protocolVersion", "content", "author",
                   "title", "link", "nsfw", "spoiler", "parentCid", "postCid"}
        if embed:
            allowed.add("crosspost")
        check(fields <= allowed and fields == set(names) and len(names) == len(fields), "signature coverage")
        check(sig["type"] == "ed25519" and not item.get("nsfw") and not item.get("spoiler"), "out of scope")
        signed = {k: item[k] for k in names}
        public = Ed25519PublicKey.from_public_bytes(b64decode(sig["publicKey"] + "=="))
        public.verify(b64decode(sig["signature"] + "=="), cbor2.dumps(signed, canonical=True))
        if embed:
            nested = item["crosspost"]
            check(set(nested) == {"cid", "comment"}, "wrong embed")
            reply = nested["comment"]
            verify_one(nested["cid"], reply)
            # The old parent is intentionally absent. We know only its signed identifier.
            check(reply["depth"] == 1 and reply["postCid"] == reply["parentCid"], "not a direct reply")
            check(reply["communityPublicKey"] != item["communityPublicKey"], "same community")

    posts = {}
    for cid, item in rows:
        check(cid not in posts, "repeated record")
        verify_one(cid, item, embed=relay and item["depth"] == 0)
        posts[cid] = item
    for item in posts.values():
        if item["depth"] == 0:
            check(not {"parentCid", "postCid"}.intersection(item), "unexpected parent")
        else:
            parent = posts[item["parentCid"]]
            check(item["depth"] == 1 and parent["depth"] == 0 and item["parentCid"] == item["postCid"]
                  and item["communityPublicKey"] == parent["communityPublicKey"], "wrong parent")
    return posts


def match(comment):
    # Reproduce the fixture using only exact words, independently of the JS parser.
    words = comment["content"].split() + [comment.get("link")]
    ids = {pg for pg in COPIES if URL + str(pg) in words}
    check(len(ids) == 1, "need one known citation")
    return ids.pop()


def collect(archives, root):
    """Keep the original reply once. An invitation to check the book adds no independent evidence."""
    notes, seen = {}, set()
    for i, archive in enumerate(archives):
        rows = [(r["cid"], r["original"]) for r in json.loads(archive.read_bytes())["records"]]
        relay = any("crosspost" in item for cid, item in rows)
        store = root / str(i)
        store.mkdir()
        posts = original_posts(rows, store, relay=relay)
        if relay:
            root_id, = [cid for cid, item in posts.items() if "crosspost" in item]
            nested = posts.pop(root_id)["crosspost"]
            answer, = posts.values()
            check(answer["parentCid"] == root_id, "missing question")
            posts[nested["cid"]] = nested["comment"]
            seen.add("relay")
        else:
            seen.add("original")
        for cid, item in posts.items():
            check(notes.setdefault(cid, item) == item, "different text attributed to a saved CID")
    return notes, seen


def notes(directory, src, posts):
    import library
    import reader_hub as hub
    with closing(library.Library(directory)) as lib:
        for pg, (year, expected) in COPIES.items():
            raw = (src / f"{pg}.txt").read_bytes()
            check(sha256(raw).hexdigest() == expected, "different text")
            source = dict(title=f"Frankenstein ({year})", source=URL + str(pg),
                          license="Project Gutenberg license (attached)", authorized=True)
            doc = lib.ingest(source, BytesIO(raw), len(raw))
            check(doc["id"] == expected, "different book")
            check(hub.list_annotations(lib, expected)["notes"] == [], "pre-existing notes")
        for cid, item in posts.items():
            anchor = {}
            if "SHA-256 " in item["content"]:
                # This known answer gives the file directly. Match it without any catalogue or parent guess.
                book, = re.findall(r"(?<!\S)SHA-256 ([0-9a-f]{64})(?!\S)", item["content"])
                check(book in {digest for _, digest in COPIES.values()}, "unrecognized file report")
                heading = re.search(r"(?m)^INTRODUCTION\.(?=\r?$)", hub.read_chapter(lib, book)["text"])
                check(heading is not None, "missing heading")
                anchor = dict(quote=heading.group(), offset=heading.start())
            else:
                book = COPIES[match(item)][1]
            text = "\n".join(filter(None, (item.get("title"), item["content"], item.get("link"),
                                           item.get("parentCid"), cid)))
            hub.save_note(lib, book, text, item_id=cid, **anchor)


def reopen(directory):
    import library
    import reader_hub as hub
    groups = {}
    with closing(library.Library(directory)) as lib:
        for pg, (year, book) in COPIES.items():
            annotations = hub.list_annotations(lib, book)["notes"]
            text = hub.read_chapter(lib, book)["text"]
            check(f"[eBook #{pg}]" in text, "wrong reader text")
            intro = bool(re.search(r"(?m)^INTRODUCTION\.\s*$", text))
            check(intro == (year == 1831), "different front matter")
            for note in annotations:
                check(note["book"] == book and note["text"].endswith(note["id"]), "lost attribution")
                if "SHA-256 " in note["text"]:
                    anchor = note["anchor"]
                    opened = hub.read_chapter(lib, book, chapter=anchor["chapter"], offset=anchor["offset"])
                    check(anchor["quote"] == "INTRODUCTION." and opened["text"].startswith(anchor["quote"]),
                          "wrong passage")
                    print("Reopened the file report at the introduction, character offset", anchor["offset"])
            groups[pg] = {n["id"]: n["text"] for n in annotations}
            print(f"Zhicang #{pg} ({year})   Notes {len(annotations)}   Introduction heading in opening text {intro}")
    return groups


def run(archive, works, zhicang, extra=None):
    sys.path.insert(0, str(zhicang))
    for k in list(os.environ):
        if k.startswith("ZC_"):
            del os.environ[k]
    with tempfile.TemporaryDirectory() as temp:
        root = Path(temp)
        os.environ["HOME"] = temp
        posts, seen = collect([archive, extra] if extra else [archive], root)
        notes(root / "library", works, posts)
        # A separate interpreter gets only Zhicang and the new library. No importer state or source files.
        completed = subprocess.run([sys.executable, "-IB", str(Path(__file__)), "reopen", zhicang, root / "library"],
                                   cwd=root, env={"PATH": os.environ["PATH"], "HOME": temp},
                                   text=True, capture_output=True, timeout=30)
        if completed.returncode:
            raise RuntimeError(completed.stderr)
        *messages, data = completed.stdout.splitlines()
        print(*messages, sep="\n")
        groups = {int(pg): items for pg, items in json.loads(data).items()}
        check(set(groups[41445]) | set(groups[42324]) == set(posts), "missing annotations")
        counts = (int("original" in seen), (3 if "original" in seen else 1) + int("relay" in seen))
        check((len(groups[41445]), len(groups[42324])) == counts, "missing or duplicated notes")
        expected = ["One correction"]
        if "original" in seen:
            expected.extend(["I disagree", "revised edition"])
        if "relay" in seen:
            expected.append("SHA-256 " + COPIES[42324][1])
        check(all(any(fragment in text for text in groups[42324].values())
                  for fragment in expected), "lost evidence")
        print("PASS  independent PKC verification and native annotation readback")


if __name__ == "__main__":
    if sys.argv[1] == "reopen":
        sys.path.insert(0, sys.argv[2])
        print(json.dumps(reopen(Path(sys.argv[3]))))
    else:
        run(*[Path(arg).resolve() for arg in sys.argv[1:]])
