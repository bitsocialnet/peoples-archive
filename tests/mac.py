"""The Mac app's download worker as one more reader in tests/web.ts.

  python3.11 -IB tests/mac.py NATIVE fetch|share FOLDER ID BTIH TRACKER FILES [ARCHIVE]

FILES is JSON: each format, with the path that a list gives it, or null.
ARCHIVE is a folder that stands in for archive.org. Without it, the archive is offline.
"""
import json
from pathlib import Path
import sys

native, action, folder, item, btih, tracker, files, *source = sys.argv[1:]
files = json.loads(files)
sys.path.insert(0, native)
import public


class Archive:
    def read(self, path, limit, start=None):
        if not source:
            raise OSError("offline")
        data = (Path(source[0]) / path).read_bytes()
        return data if start is None else data[start:start + limit]


book = {"id": item, "btih": btih}
stop = public.Stop()
options = {"public": False, "trackers": [tracker]}
try:
    if action == "fetch":
        [(kind, path)] = files.items()
        public.fetch(book, kind, Path(folder), stop, archive=Archive(), path=path, **options)
    else:
        public.share(book, files, Path(folder), stop, **options)
except public.Failed as error:
    print(json.dumps({"event": "error", "reason": str(error)}), flush=True)
    sys.exit(1)
