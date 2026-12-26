"""Interoperate with the original programs. Keep the provenance of Gutenberg IDs."""
from contextlib import closing
import asyncio
import os
import json
from pathlib import Path
import shutil
import subprocess
import sys
import xml.etree.ElementTree as ET

if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parent))
from reader import open_work, require

UPSTREAM = Path(__file__).resolve().parents[1] / "local/upstream"
ACQUIRE = "http://opds-spec.org/acquisition/open-access"


def swarmholler(folder, expected):
    # This pinned CLI opens swarmholler.db next to its executable.
    if not (folder / "swarmholler").exists():
        for item in (UPSTREAM / "swarmholler").iterdir():
            if item.name == "swarmholler" or item.suffix == ".py":
                shutil.copyfile(item, folder / item.name)
    results = json.loads(subprocess.check_output(
        [sys.executable, "-EBs", str(folder / "swarmholler"), "--catalog", "books", "--json",
         "--title", "Frankenstein", "--author", "Shelley"], timeout=20))
    hits = sorted((-item["source_id"], item["year"]) for item in results)
    require(hits == expected, f"unexpected Swarmholler results: {hits}")
    print("Swarmholler CLI", hits)
    return hits


def feed(editions, files):
    # Expose only works that this reader has already retrieved and verified.
    root = ET.Element("feed", xmlns="http://www.w3.org/2005/Atom")
    updated = "2026-12-26T00:00:00Z"
    ET.SubElement(root, "id").text = "urn:peoples-archive:reading-room"
    ET.SubElement(root, "title").text = "Reading room"
    ET.SubElement(root, "updated").text = updated
    ET.SubElement(root, "link", href="shelf.xml", rel="self", type="application/atom+xml")
    ET.SubElement(root, "link", href="shelf.xml", rel="start", type="application/atom+xml")
    for row in editions.values():
        filename = str(row["pg"]) + ".txt"
        if not (files / filename).exists():
            continue
        open_work(row, (files / filename).read_bytes())
        item = ET.SubElement(root, "entry")
        ET.SubElement(item, "id").text = "urn:sha256:" + row["sha256"]
        ET.SubElement(item, "title").text = f"{row['title']} ({row['year']})"
        ET.SubElement(ET.SubElement(item, "author"), "name").text = row["author"]
        ET.SubElement(item, "updated").text = updated
        ET.SubElement(item, "summary").text = f"English, Gutenberg #{row['pg']}"
        ET.SubElement(item, "link", rel=ACQUIRE, href=filename, type="text/plain")
    return ET.tostring(root, encoding="utf-8", xml_declaration=True)


def zhicang(home, editions, files, selection):
    # Upstream Python modules have common names and import-time path changes.
    # Run them in their own interpreter so they cannot affect later BitTorrent workers.
    shelf = files / "shelf.xml"
    shelf.write_bytes(feed(editions, files))
    subprocess.run([sys.executable, "-IB", str(Path(__file__).resolve()), "read", str(home), str(files)],
                   input=json.dumps(editions[selection]).encode(), check=True, timeout=30,
                   env={"PATH": os.environ["PATH"], "HOME": str(home)})


def read_in_zhicang(home, files, row):
    selection = row["pg"]
    sys.path.insert(0, str(UPSTREAM / "zhicang"))
    import library
    import migrator
    import reader_hub
    shelf = files / "shelf.xml"
    entries = migrator.parse_opds_feed(shelf.read_bytes())["entries"]
    label = f"{row['title']} ({row['year']})"
    item, = (i for i in entries if i["title"] == label)
    link, = item["links"]
    require(link["rel"] == ACQUIRE and link["href"] == f"{selection}.txt", "edition link")
    work = (files / link["href"]).read_bytes()
    open_work(row, work)
    # Its OPDS parser discovers an entry. Explicit glue moves the local bytes to its Library API.
    with closing(library.Library(home)) as lib:
        with (files / link["href"]).open("rb") as stream:
            doc = lib.ingest(dict(title=label, license="Project Gutenberg license (attached)",
                                  source=f"https://www.gutenberg.org/ebooks/{selection}", authorized=True),
                             stream, len(work))
        require(doc["id"] == row["sha256"], "library imported another file")
    with closing(library.Library(home)) as reopened:
        open_work(row, reopened.read(row["sha256"]))
        manifest = reader_hub.read_manifest(reopened, row["sha256"])
        chapter = reader_hub.read_chapter(reopened, row["sha256"])
        require(manifest["kind"] == "ebook" and manifest["format"] == "text/plain", "unsupported reading format")
        require(chapter["book_title"] == label and f"[eBook #{selection}]" in chapter["text"], "wrong reader text")
    print(f"Zhicang OPDS + Library  {label}  {len(work)} bytes verified, {len(chapter['text'])} characters in reader")


def openbooksearch(folder):
    subprocess.run([sys.executable, "-IB", str(Path(__file__).resolve()), "search", str(folder)], check=True,
                   timeout=30, env={"PATH": os.environ["PATH"], "HOME": str(folder)})


async def query_adapter(folder):
    pkg = UPSTREAM / "open-book-search/packages"
    sys.path[:0] = [str(UPSTREAM / "zhconv"), str(pkg / "core"), str(pkg / "adapters")]
    from obs_adapters.config import SourceConfig
    from obs_adapters.swarmholler import SwarmhollerAdapter
    from obs_core.models import AdapterQuery
    adapter = SwarmhollerAdapter(SourceConfig(source_id="swarmholler", options={"catalog_dir": str(folder)}))
    try:
        require("swarmholler" in adapter.available_catalogs(), "catalogue missing")
        # Use the inner query too so suppressed SQL errors can't count as an empty result.
        direct = adapter._query_swarmholler(folder / "swarmholler.db", '"Frankenstein"', 20)
        result = await adapter.search(AdapterQuery(text="Frankenstein"))
        require(not direct and not result.records, "recheck Gutenberg policy in this version")
        print("OpenBookSearch adapter  0 matches (excludes negative Gutenberg IDs)")
    finally:
        await adapter.aclose()


if __name__ == "__main__":
    if sys.argv[1] == "read":
        read_in_zhicang(Path(sys.argv[2]), Path(sys.argv[3]), json.load(sys.stdin))
    elif sys.argv[1] == "search":
        asyncio.run(query_adapter(Path(sys.argv[2])))
    else:
        raise ValueError("unknown probe")
