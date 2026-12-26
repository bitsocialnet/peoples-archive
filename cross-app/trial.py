"""One known reading group, two Seedit posts, a 5chan correction and two independent readers."""
from contextlib import contextmanager
import json
import os
from pathlib import Path
import secrets
import subprocess
import tempfile

from lab import BUILDS, HERE, ROOT, actor, require
from apps import forum, post, reply

LOADER = ROOT.parent / "bitsocial-discovery/node_modules/tsx/dist/esm/index.mjs"
INDEX_NODE = os.environ.get("INDEX_NODE", "node")
FIRST = "Gothic literature"
SECOND = "Textual criticism"
LINK_A = "https://www.gutenberg.org/ebooks/41445"
LINK_B = "https://www.gutenberg.org/ebooks/42324"
NOTE = "One correction for our seminar. The new introduction is in the revised text at " + LINK_B


def execute(args, home, stdin, rpc="", database=None):
    env = {"HOME": str(home), "PATH": os.environ["PATH"], "LOG_LEVEL": "silent"}
    if database:
        env.update(DB_PATH=str(database), CRAWL_TIMEOUT_MS="20000")
        if rpc:
            env["PKC_RPC_URL"] = rpc
    if "PKC_ROOT" in os.environ:
        env["PKC_ROOT"] = os.environ["PKC_ROOT"]
    run = subprocess.run(args, cwd=ROOT, input=stdin, env=env, text=True, capture_output=True, timeout=60)
    if run.returncode:
        log = run.stdout + run.stderr
        if rpc:
            log = log.replace(rpc, "[lab node]").replace(rpc.rsplit("/", 1)[-1], "[temporary access]")
        raise RuntimeError(log[:1750])
    return run.stdout


@contextmanager
def client(swarm, peers):
    with tempfile.TemporaryDirectory() as temp:
        place = Path(temp)
        with actor(place / "node", swarm, peers) as info:
            yield place, info["rpc"]
    require(not place.exists(), "used node directory remained")


def experiment(output, db):
    swarm = secrets.token_hex(32)
    with tempfile.TemporaryDirectory() as temp:
        first, second = Path(temp) / "first", Path(temp) / "second"
        peers = [first, second]
        with actor(first, swarm, [], FIRST, pseudonymous=True) as a, actor(second, swarm, [first], SECOND) as b:
            entry = a["key"]
            require(entry != b["key"], "same community")
            with client(swarm, peers) as (_, rpc):
                one = post(rpc, entry, FIRST, "Read the 1818 Frankenstein for our seminar",
                           "This is the first edition. Compare the later introduction in s/" + b["key"] + ".", LINK_A)
            with client(swarm, peers) as (_, rpc):
                two = post(rpc, b["key"], SECOND, "Which Frankenstein has the later introduction?",
                           "Use the revised edition from 1831. The seminar link points to the earlier text.", LINK_B)
            with client(swarm, peers) as (_, rpc):
                reply(rpc, one, NOTE)
            # Archive only after the authors' clients (including their RPC stores) have gone.
            with client(swarm, peers) as (home, rpc):
                value = execute(["node", "--import", LOADER, HERE / "collect.mjs"], home,
                                json.dumps(dict(rpc=rpc, start=entry)), rpc)
                sources = json.loads(value)
                require([s["key"] for s in sources] == [entry, b["key"]], "missed second group")
                first_post, second_post = [s["posts"][0] for s in sources]
                require([first_post["cid"], second_post["cid"]] == [one, two], "wrong post")
                correction, = first_post["replies"]
                require(json.loads(correction["raw"])["content"] == NOTE, "wrong correction")
                for record in (first_post, correction):
                    wire = json.loads(record["raw"])
                    require(wire["pseudonymityMode"] == "per-post" and not wire.get("author", {}).get("wallets"),
                            "expected thread alias without wallet fields")
                print("Verified", one, two, correction["cid"], "from one community address")
            print("OUTAGE  People's Archive client, node and temporary storage gone")
            # Neither reader gets the publication IDs or the first reader's collected data.
            with client(swarm, peers) as (_, rpc):
                viewed = forum(rpc, entry)
                require([p["cid"] for p in viewed] == [one, two], "Forum found different posts")
                require([p["links"] for p in viewed] == [[LINK_A], [LINK_B]], "Forum lost citations")
                require(any(NOTE in r for r in viewed[0]["replies"]), "Forum lost reply")
                print("Forum recovered the two original links and the correction")
            with client(swarm, peers) as (home, rpc):
                require(not db.exists(), "indexer was warm")
                execute([INDEX_NODE, "--import", LOADER, HERE / "indexer.mjs", "crawl"], home, entry, rpc, db)
                print("Independent Indexer crawled both groups starting with the first address")
    require(not first.exists() and not second.exists(), "publisher storage still present")
    print("OUTAGE  all community nodes and their storage gone")
    with tempfile.TemporaryDirectory() as empty:
        archived = json.loads(execute([INDEX_NODE, HERE / "indexer.mjs", "read"], empty, "", database=db))
    indexed = {record["cid"]: record for record in archived["records"]}
    hits = archived["hits"]
    print("Indexer hits by query", {key: len(rows) for key, rows in hits.items()})
    require(set(indexed) == {one, two, correction["cid"]}, "missing archived contribution")
    exact = 0
    for entry in (first_post, second_post, correction):
        saved = indexed[entry["cid"]]
        original = json.loads(entry["raw"])
        for field in ("title", "content", "link", "parentCid"):
            require(saved[field] == original.get(field), f"indexer mismatch in {field}")
        exact += saved.get("original") == original
    print(f"Indexer search after restart returned 2 posts and 1 reply. Original JSON objects retained {exact}/3")
    require(exact == 3, "archive missing original publication data")
    require(hits["text"] == [correction["cid"]] and hits["link"] == [two] and not hits["both"],
            "recheck the Indexer search comparison")
    require(set(hits["subject"]) == {one, two}, "unexpected title search")
    output.write_text(json.dumps(sources, ensure_ascii=False, indent=2) + "\n")
    output.with_name("indexer.json").write_text(json.dumps(archived, ensure_ascii=False, indent=2) + "\n")
    print("PASS  replay at", output.relative_to(ROOT))


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as directory:
        run = Path(tempfile.mkdtemp(prefix="run-", dir=BUILDS))
        experiment(run / "discussion.json", Path(directory) / "discussions.db")
