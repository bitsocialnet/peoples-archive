"""Positive control. Stock Git and SSH signing, no PKC, IPFS or project verifier."""
from hashlib import sha256
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

if not __debug__:
    raise RuntimeError("Run the control without optimization")


def git(repo, *args, success=True):
    env = {"HOME": str(repo), "PATH": os.environ["PATH"], "GIT_CONFIG_GLOBAL": os.devnull,
           "GIT_CONFIG_NOSYSTEM": "1", "GIT_TERMINAL_PROMPT": "0", "GIT_ALLOW_PROTOCOL": "file"}
    result = subprocess.run(["git", "-c", "core.hooksPath=" + os.devnull, "-c", "gpg.format=ssh",
                             "-c", "gpg.ssh.allowedSignersFile=" + str(repo / "accepted"),
                             *args], env=env, cwd=repo, capture_output=True, timeout=15)
    if success != (result.returncode == 0):
        raise RuntimeError(f"Unexpected result from git {args[0]}: {result.stderr.decode()[:250]}")
    return result.stdout


def contribute(store, index, edition, prior=None):
    target = store / f"{index}.bundle"
    with tempfile.TemporaryDirectory() as temp:
        repo = Path(temp)
        git(repo, "init", "-q", "-b", "shelf")
        if prior:
            git(repo, "fetch", prior, "shelf")
            git(repo, "merge", "--ff-only", "FETCH_HEAD")
        key = repo / "ephemeral"
        subprocess.run(["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-C", "local-test", "-f", key],
                       env={"PATH": os.environ["PATH"], "HOME": temp}, check=True, timeout=10)
        author = f"editor-{index}@example.invalid"
        approval = author + " " + key.with_suffix(".pub").read_text()
        (repo / "editions.jsonl").write_bytes(edition)
        git(repo, "add", "editions.jsonl")
        git(repo, "-c", f"user.name=Editor {index}", "-c", "user.email=" + author,
            "-c", "user.signingkey=" + str(key), "commit", "-S", "-m", f"Catalogue {index}")
        git(repo, "bundle", "create", target, "shelf")
    assert not repo.exists()
    return target, approval


def run(folder=None):
    if folder is None:
        # A Git export contains the three public rows, no books or previous runs.
        after = (Path(__file__).resolve().parent / "example/editions.jsonl").read_bytes()
        assert len(after.splitlines()) == 3
        before = b"".join(after.splitlines(keepends=True)[:2])
    else:
        before = (folder / "before/editions.jsonl").read_bytes()
        after = (folder / "after/editions.jsonl").read_bytes()
    assert after.startswith(before) and len(after) > len(before)
    with tempfile.TemporaryDirectory() as temp:
        store = Path(temp).resolve()
        one, a = contribute(store, 1, before.splitlines(keepends=True)[0])
        two, b = contribute(store, 2, before, one)
        reader = store / "reader"
        reader.mkdir()
        git(reader, "init", "-q", "-b", "shelf")
        allowed = reader / "accepted"
        allowed.write_text(a + b)
        git(reader, "fetch", two, "shelf")
        git(reader, "verify-commit", "FETCH_HEAD~1", "FETCH_HEAD")
        git(reader, "merge", "--ff-only", "FETCH_HEAD")
        assert (reader / "editions.jsonl").read_bytes() == before
        # The third curator is created only after both previous key directories have vanished.
        three, c = contribute(store, 3, after, two)
        git(reader, "fetch", three, "shelf")
        git(reader, "verify-commit", "FETCH_HEAD", success=False)
        assert (reader / "editions.jsonl").read_bytes() == before
        allowed.write_text(a + b + c)
        git(reader, "verify-commit", "FETCH_HEAD~2", "FETCH_HEAD~1", "FETCH_HEAD")
        git(reader, "merge-base", "--is-ancestor", "HEAD", "FETCH_HEAD")
        git(reader, "merge", "--ff-only", "FETCH_HEAD")
        actual = (reader / "editions.jsonl").read_bytes()
        assert actual == after
        git(reader, "fetch", two, "shelf")
        git(reader, "merge-base", "--is-ancestor", "HEAD", "FETCH_HEAD", success=False)
        if folder is not None:
            for line in actual.splitlines():
                row = json.loads(line)
                # Retained files are a separate input, never committed to any repository here.
                assert type(row["pg"]) is int
                book = folder / "books" / f"{row['pg']}.txt"
                assert sha256(book.read_bytes()).hexdigest() == row["sha256"]
        print("PASS  stock Git recovered from local bundles, unknown signer refused, new signer selected,")
        print("      stale ancestry refused, catalogue", sha256(actual).hexdigest())
        print("All separately held works verified." if folder else "Catalogue only. No book availability tested.")


if __name__ == "__main__":
    run(Path(sys.argv[1]) if len(sys.argv) > 1 else None)
