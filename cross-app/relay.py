"""Follow one recorded correction into a new reading group on a new private network."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import secrets
import tempfile

from apps import action
from lab import BUILDS, HERE, ROOT, actor, browser, require
from trial import INDEX_NODE, LOADER, client, execute, read_notes

TITLE = "Frankenstein seminar. Can anyone check this against the book?"


def select(path):
    archive = json.loads(path.read_bytes())
    with tempfile.TemporaryDirectory() as home:
        notes = read_notes(home, archive)
    citation, = [n for n in notes.values() if n["pg"] == 42324 and n["parentPg"] == 41445]
    source, = [row for row in archive["records"] if row["cid"] == citation["cid"]]
    return dict(cid=source["cid"], comment=source["original"])


def check_copy(link):
    # A separate reader has a local Gutenberg copy. Nothing is downloaded or uploaded.
    require(link == "https://www.gutenberg.org/ebooks/42324", "wrong book")
    book = (ROOT / "local/readers-sources/42324.txt").read_bytes()
    lines = book.decode("utf-8-sig").splitlines()
    require(lines[54].strip() == "1831." and lines[59].strip() == "INTRODUCTION.", "different printing")
    return ("Confirmed. In my plain text the year is 1831 on line 55 and INTRODUCTION. is on line 60. "
            "SHA-256 " + sha256(book).hexdigest())


def respond(rpc, key):
    # Start with only the new group address. The neutral wrapper carries neither a URL nor the answer.
    with browser("seedit", rpc) as (origin, run):
        view = action(run, """
            await page.goto(input.url);
            const topic=page.getByText(input.title,{exact:true}).first();
            await topic.click({timeout:19000});
            await page.locator('article h1').first().waitFor({timeout:12000});
            const copy=page.locator('article section[aria-label]').filter({hasText:'Origin unconfirmed'}).first();
            await copy.waitFor({timeout:15000});
            const links=await copy.locator('a').evaluateAll(as=>as.map(a=>a.href).filter(x=>x.startsWith('https://')));
            return {url:page.url(), text:await copy.innerText(), links};
        """, url=origin + "#/s/" + key, title=TITLE)
        link, = view["links"]
        text = check_copy(link)
        print("Seedit showed Origin unconfirmed and linked", link)
        action(run, """
            const form = page.locator('section[aria-labelledby="modern-comments-heading"] form').first();
            await form.locator('textarea').fill(input.text,{timeout:10000});
            await form.locator('button[type=submit]').click({timeout:7000});
            await page.getByText(input.text.slice(0,32),{exact:false}).last().waitFor({timeout:14000});
            return true;
        """, text=text)
        return view, text


def run(path):
    copy = select(path)
    print("Selected", copy["cid"], "from the offline Indexer capture")
    swarm = secrets.token_hex(32)
    with tempfile.TemporaryDirectory() as temp:
        host = Path(temp) / "new"
        with actor(host, swarm, [], "Shelley reading circle") as group:
            with client(swarm, [host]) as (home, rpc):
                data = dict(rpc=rpc, communityPublicKey=group["key"], crosspost=copy, title=TITLE)
                cid = execute(["node", HERE / "relay.mjs"], home, json.dumps(data), rpc)
                print("Fresh community accepted the embedded reply via pkc-js", cid)
            with client(swarm, [host]) as (_, rpc):
                view, text = respond(rpc, group["key"])
                require(cid in view["url"] and copy["comment"]["content"] in view["text"], "wrong preview")
                print("A fresh Seedit session checked the file and posted line numbers and a digest")
            with client(swarm, [host]) as (home, rpc):
                db = Path(temp) / "discussions.db"
                execute([INDEX_NODE, "--import", LOADER, HERE / "indexer.mjs", "crawl-relay"],
                        home, group["key"], rpc, db)
        print("Third host offline. Reopening its separate Indexer database")
        with tempfile.TemporaryDirectory() as offline:
            result = json.loads(execute([INDEX_NODE, HERE / "indexer.mjs", "read-relay"], offline, "", database=db))
        original, response = result["records"]
        require(original["cid"] == cid and original["original"]["crosspost"] == copy, "different embedded record")
        require(response["original"]["parentCid"] == cid and response["original"]["content"] == text, "missing reply")
        require(result["hits"] == {"q=Frankenstein": [cid], "q=42324": [], "url=42324": [],
                                    "q=1831": [response["cid"]], "q=correction": []}, "search behavior changed")
        print("New Indexer returned the exact original correction and fresh response", response["cid"])
        print("Search results", {k: len(ids) for k, ids in result["hits"].items()})
    out = Path(tempfile.mkdtemp(prefix="relay-", dir=BUILDS)) / "relay.json"
    out.write_text(json.dumps(result, indent=2, ensure_ascii=False) + "\n")
    print("PASS  replay at", out.relative_to(ROOT))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("indexer", nargs="?", type=Path, default=HERE / "example/indexer.json",
                        help="the Indexer capture from a four-message lab trial")
    run(parser.parse_args().indexer)
