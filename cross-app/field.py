"""Build the 20-item study packet and measure retrieval, without human responses or network queries."""
import argparse
import asyncio
from collections import defaultdict
import csv
import gzip
from hashlib import sha256
from io import StringIO
import json
from pathlib import Path
import sys
import tempfile

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "handoff"))
from gutenberg_control import AdapterQuery, GutenbergAdapter, SourceConfig, httpx

CSV_DIGEST = "585d9527f0e569be358c8941a811431c62794e22773bbb8088c1c464073c2841"


def check(ok, message):
    if not ok:
        raise ValueError(message)


async def measure(data, cases, collisions):
    def offline(request):
        raise httpx.ConnectError("offline control", request=request)

    with tempfile.TemporaryDirectory() as temp:
        cache = Path(temp) / "pg_catalog.csv"
        cache.write_bytes(data)
        config = SourceConfig(source_id="gutenberg", options={"catalog_cache_path": str(cache)})
        observed = []
        async with httpx.AsyncClient(transport=httpx.MockTransport(offline)) as client:
            async with GutenbergAdapter(config, client=client) as adapter:
                for case, ids in zip(cases, collisions, strict=True):
                    result = await adapter.search(AdapterQuery(text=case["query"], page_size=50))
                    hits = [int(row.source_record_id) for row in result.records]
                    check(hits and all(r.extra["catalog"] == "pg_catalog.csv" for r in result.records), "wrong input")
                    target = case["answer"]
                    observed.append(dict(ids=ids, first=hits[0], found=sum(i in hits for i in ids),
                                         rank=hits.index(target)+1 if target in hits else None))
        return observed


def render(data, output):
    check(sha256(data).hexdigest() == CSV_DIGEST, "wrong catalogue date or bytes")
    pairs = defaultdict(list)
    rows = {}
    for row in csv.DictReader(StringIO(data.decode("utf-8-sig"), newline="")):
        pg = int(row["Text#"])
        check(pg not in rows, "repeated ID")
        rows[pg] = row
        if row["Type"] == "Text" and row["Authors"] and row["Title"]:
            pairs[(row["Title"], row["Authors"], row["Language"])].append(pg)
    groups = sorted(sorted(ids) for ids in pairs.values() if len(ids) > 1)
    english = [group for group in groups if rows[group[0]]["Language"] == "en"]
    cases = json.loads((HERE / "cases.json").read_bytes())
    selection = english[:20]
    check([x["group"] for x in cases] == [group[0] for group in selection], "selection drift")
    observed = asyncio.run(measure(data, cases, selection))
    fields = StringIO(newline="")
    questionnaire = csv.writer(fields, lineterminator="\n")
    questionnaire.writerow(["case", "work", "request", "answer_id_or_unclear", "source", "seconds"])
    key = ["# Edition study answer key", "",
           "Keep this file out of the participant packet. The last column is the position of the target among "
           "the first 50 results of a title search in the offline Gutenberg adapter. A dash means the question "
           "deliberately lacks enough information to choose one copy. A linked ID in the answer need not be "
           "in the exact-title group.", "",
           "| Case | Work | Matching catalogue IDs | Answer | Evidence from the linked Gutenberg records | First result | Target rank |",
           "|---:|---|---|---|---|---:|---:|"]
    link = lambda pg: f"[#{pg}](https://www.gutenberg.org/ebooks/{pg})"
    unique = retrieved = first = latest = 0
    for i, (case, item) in enumerate(zip(cases, observed, strict=True), 1):
        ids, answer = item["ids"], case["answer"]
        query = case["query"]
        questionnaire.writerow([i, query, case["prompt"], "", "", ""])
        if answer:
            unique += 1
            retrieved += item["rank"] is not None
            first += item["first"] == answer
            latest += max(ids, key=lambda pg: rows[pg]["Issued"]) == answer
        links = ", ".join(map(link, ids))
        decision = link(answer) if answer else "Unclear"
        rank = (item["rank"] or "Absent") if answer else "–"
        key.append(f"| {i} | {query} | {links} | {decision} | {case['reason']} | {item['first']} | {rank} |")
    counts = dict(records=len(rows), groups=len(groups), grouped=sum(map(len,groups)),
                  english_groups=len(english), english_grouped=sum(map(len,english)), questions=len(cases),
                  candidates=sum(map(len, selection)), found=sum(x["found"] for x in observed),
                  single_answer=unique, target_top_50=retrieved, first_correct=first, latest_correct=latest)
    print(json.dumps(counts, indent=2))
    check(counts == {"records": 79823, "groups": 284, "grouped": 676, "english_groups": 243,
                     "english_grouped": 588, "questions": 20, "candidates": 43, "found": 43,
                     "single_answer": 16, "target_top_50": 16, "first_correct": 5, "latest_correct": 9},
          "comparison changed, check the question set and adapter")
    key.append("\n[Study design and limits](../../research/field-study.md) · [Blank questionnaire](questions.csv)")
    for name,text in (("answer-key.md","\n".join(key)+"\n"),("questions.csv", fields.getvalue())):
        dest = HERE / "example" / name
        if output:
            dest.write_text(text, encoding="utf-8")
        check(dest.read_text(encoding="utf-8") == text, "packet mismatch " + name)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--csv", type=Path, default=HERE.parent / "local/pg_catalog-2026-12-20.csv.gz")
    parser.add_argument("--write", action="store_true", help="regenerate both study files")
    args = parser.parse_args()
    data = args.csv.read_bytes()
    render(gzip.decompress(data) if args.csv.suffix == ".gz" else data, args.write)
