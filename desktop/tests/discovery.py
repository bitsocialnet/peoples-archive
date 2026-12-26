"""Verify the cold-start reader and negative cases without the GUI."""
import json
from pathlib import Path
import subprocess
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lab"))
from network import ROOT, network


if __name__ == "__main__":
    with network() as net:
        subprocess.run(["node", "desktop/tests/discovery.mjs"], cwd=ROOT, timeout=40, check=True,
                       input=json.dumps(net.connection), text=True)
