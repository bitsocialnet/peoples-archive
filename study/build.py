"""Reproduce the local HTML study from a Project Gutenberg catalogue CSV. No network."""
import csv
import hashlib
import json
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parent.parent


def catalogue(path):
    if path.stat().st_size > 64 * 1024**2:
        raise ValueError("CSV exceeds the study's 64 MiB limit")
    records = {}
    with path.open(encoding="utf-8-sig", newline="") as stream:
        for row in csv.DictReader(stream, strict=True):
            key = row["Text#"]
            if not re.fullmatch(r"[1-9][0-9]{0,8}", key) or key in records:
                raise ValueError(f"Bad or repeated Gutenberg ID at row {len(records)+1}")
            fields = [" ".join(row[k].split()) for k in ("Title", "Authors", "Language", "Type")]
            if len(records) >= 150_000 or max(map(len, fields)) > 8192:
                raise ValueError("Catalogue exceeds study limits")
            records[key] = [key, *fields]
    if not records:
        raise ValueError("Empty catalogue")
    return records


def render(template, rows):
    start = '<script id="catalogue" type="application/json">'
    head, body = template.split(start)
    original, tail = body.split("</script>", 1)
    # The annotated examples depend on these exact source records.
    for seed in json.loads(original):
        if rows.get(seed[0]) != seed:
            raise ValueError(f"Review the changed example #{seed[0]} before rebuilding")
    data = json.dumps(list(rows.values()), ensure_ascii=False, separators=(",", ":"))
    return head + start + data.replace("<", r"\u003c") + "</script>" + tail


if __name__ == "__main__":
    path = Path(sys.argv[1])
    rows = catalogue(path)
    output = render((ROOT / "study/index.html").read_text(encoding="utf-8"), rows)
    local = ROOT / "local"
    local.mkdir(exist_ok=True)
    target = local / "peoples-archive.html"
    target.write_text(output, encoding="utf-8")
    print("Input SHA-256", hashlib.sha256(path.read_bytes()).hexdigest())
    print(len(rows), "Gutenberg records in", target, target.stat().st_size, "bytes")
