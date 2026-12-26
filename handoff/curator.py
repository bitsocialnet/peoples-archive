"""Bridge ephemeral curator processes to ModelSwarm's portable publication verifier."""
import json
import os
from pathlib import Path
import subprocess

from reader import COLLECTION, SCHEMA, compact, digest, require, snapshot, verify, verify_record


ROOT = Path(__file__).resolve().parents[1]


def bridge(action, data):
    protocol = ROOT / "handoff/record.mjs"
    result = subprocess.run(["node", str(protocol), action], cwd=ROOT, input=compact(data).encode(),
                            stdout=subprocess.PIPE, timeout=30, check=True,
                            env={k: v for k, v in os.environ.items() if k in
                                 ("HOME", "PATH", "TMPDIR", "MODELSWARM_ROOT", "PKC_ROOT")})
    return json.loads(result.stdout)


def header(rows, sequence, parent):
    data = snapshot(rows)
    return dict(schema=SCHEMA, collection=COLLECTION, sequence=sequence, parent=parent,
                count=len(rows), bytes=len(data), sha256=digest(data))


def append(bundle, policy, row):
    history, previous, rows = [], None, []
    if bundle is not None:
        editions, previous = verify(bundle, policy)
        rows = list(editions.values())
        history = json.loads(bundle)
    rows.append(row)
    announcement = bridge("sign", header(rows, len(history) + 1, previous))
    record = announcement["raw"]
    require(verify_record(record) == (announcement["address"], announcement["digest"], announcement["header"]),
            "Python and ModelSwarm disagree")
    history.append({"record": record, "rows": rows})
    return compact(history).encode(), announcement


def cross_check(bundle):
    records = [item["record"] for item in json.loads(bundle)]
    checks = bridge("verify", records)
    for raw, check in zip(records, checks, strict=True):
        require(verify_record(raw) == (check["address"], check["digest"], check["header"]),
                "independent verifier mismatch")
    return [result["cid"] for result in checks]
