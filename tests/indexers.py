"""Running an indexer, and following one, on a private Bitsocial network.

    local/lab-env/bin/python -B tests/indexers.py

The environment is the one that handoff/README.md sets up.

Everything runs on this Mac: a community, a node, the indexer tool, the web app
in Chrome and the packaged Mac app. Nothing is posted anywhere else.
"""
import json
from pathlib import Path
import secrets
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "cross-app"))
from lab import actor

with tempfile.TemporaryDirectory(prefix="pa-idx-") as temp:
    base = Path(temp).resolve()
    swarm = secrets.token_hex(32)
    with actor(base / "community", swarm, [], "Reading Room", question=True) as community, \
         actor(base / "node", swarm, [base / "community"]) as node:
        (base / "work").mkdir()
        result = subprocess.run(["node", "tests/indexers.ts"], cwd=ROOT, timeout=300, text=True,
                                input=json.dumps({"community": community["key"], "node": node["rpc"], "folder": str(base / "work")}))
sys.exit(result.returncode)
