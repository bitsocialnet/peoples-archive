"""Own a private trial until the controlling desktop closes its pipe."""
from contextlib import redirect_stdout
import json
from pathlib import Path
import select
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from network import network


def send(data):
    print(json.dumps(data), file=sys.__stdout__, flush=True)


def progress(phase):
    if select.select([sys.stdin], [], [], 0)[0]:
        raise InterruptedError()
    send(dict(phase=phase))


if __name__ == "__main__":
    try:
        # Keep human-readable diagnostics off the control pipe. The sole
        # credential is returned once and never passed as a command argument.
        with redirect_stdout(sys.stderr), network(progress) as trial:
            send(dict(phase="ready", connection=trial.connection))
            sys.stdin.buffer.read(1)
    except (BrokenPipeError, InterruptedError):
        pass
