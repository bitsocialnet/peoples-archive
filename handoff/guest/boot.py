"""Build a RAM-only guest. The sole library input at boot is the reader's initial trust file."""
import base64
import hashlib
import io
import json
from pathlib import Path
import stat
import subprocess
import sys
import tarfile
import tempfile
from threading import Timer


HERE = Path(__file__).resolve().parent
LOCAL = HERE.parents[1] / "local"
RUNTIME = LOCAL / "guest"
KERNEL = str(RUNTIME / "kernel")
ALPINE = "ec3045bc27d4fdb0a6f4405f7f8a71058477832225c03f853f062e949d442964"


def vellum(put, exe):
    # All three archives are data on the host. No package scripts or host installation.
    def checked(filename, expected):
        path = RUNTIME / filename
        if hashlib.sha256(path.read_bytes()).hexdigest() != expected:
            raise ValueError(f"Unexpected {filename} digest")
        return path

    src = checked("vellum.tar.gz", "44e00e621073f7bafd2896bf1e2c45426285a38bdb32617d1c5f67f782cf5650")
    with tarfile.open(src) as archive:
        put("app/vellum", archive.extractfile("vellum").read(), exe)
    for name, info in json.loads((HERE / "debian.json").read_bytes()).items():
        package = checked(name + ".deb", info["sha256"])
        data = subprocess.check_output(["tar", "-Ox", "-f", package, "data.tar.xz"])
        with tarfile.open(fileobj=io.BytesIO(data)) as archive:
            for lib in info["libraries"]:
                put("lib/" + lib, archive.extractfile("./usr/lib/aarch64-linux-gnu/" + lib).read(), exe)
                prefix, suffix = lib.split(".so.")
                short = prefix + ".so." + suffix.split(".")[0]
                if lib != short:
                    put("lib/" + short, lib.encode(), stat.S_IFLNK | 0o777)


def ramdisk(out, trust):
    # newc archive, including /dev/console without creating device nodes on the Mac.
    written = set()

    def put(name, data=b"", mode=stat.S_IFREG | 0o644, device=(0, 0)):
        if name in written:
            return
        if "/" in name:
            put(name.rsplit("/", 1)[0], mode=stat.S_IFDIR | 0o755)
        written.add(name)
        key = name.encode() + b"\x00"
        fields = [len(written), mode, 0, 0, 1, 0, len(data), 0, 0, *device, len(key), 0]
        out.write(b"070701" + "".join(f"{n:08x}" for n in fields).encode() + key)
        out.write(bytes(-out.tell() % 4))
        out.write(data)
        out.write(bytes(-out.tell() % 4))

    exe = stat.S_IFREG | 0o755
    for name in ("tmp", "sys", "proc"):
        put(name, mode=stat.S_IFDIR | 0o755)
    put("dev/console", mode=stat.S_IFCHR | 0o600, device=(5, 1))
    archive = RUNTIME / "alpine.tar.gz"
    if hashlib.sha256(archive.read_bytes()).hexdigest() != ALPINE:
        raise ValueError("Review Alpine image checksum")
    with tarfile.open(archive) as alpine:
        for name in ("bin/busybox", "lib/ld-musl-aarch64.so.1"):
            put(name, alpine.extractfile("./" + name).read(), exe)
    put("lib/libc.musl-aarch64.so.1", b"ld-musl-aarch64.so.1", stat.S_IFLNK | 0o777)
    python = RUNTIME / "python/cpython-3.12.16-linux-aarch64-musl"
    put("python/bin/python3.12", (python / "bin/python3.12").read_bytes(), exe)
    for folder, prefix in ((python / "lib/python3.12", "python/lib/python3.12"), (RUNTIME / "modules", "modules")):
        for path in sorted(folder.rglob("*")):
            if path.is_file() and not path.is_symlink() and path.suffix not in (".pyc", ".pyo"):
                put(prefix + "/" + path.relative_to(folder).as_posix(), path.read_bytes())
    vellum(put, exe)
    put("init", (HERE / "init").read_bytes(), exe)
    put("trust.json", json.dumps(trust).encode())
    put("app/reader.py", (HERE.parent / "reader.py").read_bytes())
    put("app/replay.py", (HERE / "replay.py").read_bytes())
    for item in (LOCAL / "upstream/swarmholler").iterdir():
        if item.name == "swarmholler" or item.suffix == ".py":
            put("app/" + item.name, item.read_bytes())
    put("TRAILER!!!")


def run(folder):
    policy = json.loads((folder / "reader-choice.json").read_bytes())
    choice = policy["follow"].pop(policy["checkpoint"]).encode()
    public = {key: folder / key / "history.json" for key in ("before", "after")}
    for stage in ("before", "after"):
        public[stage + "-catalogue"] = folder / stage / "editions.jsonl"
    for pg in ("46", "41445", "42324"):
        public[pg] = folder / "books" / f"{pg}.txt"
    boot(policy, lambda key: choice if key == "choice" else public[key].read_bytes())


def boot(policy, fetch, expected=None):
    with tempfile.TemporaryDirectory(dir=RUNTIME) as temp:
        image = Path(temp) / "initrd"
        with image.open("xb") as out:
            ramdisk(out, policy)
        args = [str(RUNTIME / "boot"), KERNEL, str(image)]
        payloads = {}
        passed = False
        with subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE) as vm:
            watchdog = Timer(60, vm.kill)
            watchdog.start()
            try:
                for raw in vm.stdout:
                    line = raw.decode(errors="replace").strip()
                    if not line.startswith("NEED "):
                        if "Kernel panic" in line:
                            raise RuntimeError(line)
                        print(line, flush=True)
                        if line.startswith("GUEST PASS "):
                            passed = expected is None or line == "GUEST PASS " + expected
                        continue
                    _, key, offset = line.split()
                    if key not in payloads:
                        payloads[key] = fetch(key)
                    start = int(offset)
                    block = payloads[key][start:start+2048]
                    vm.stdin.write((base64.b64encode(block) if block else b".") + b"\n")
                    vm.stdin.flush()
                if vm.wait(timeout=10) or not passed:
                    raise RuntimeError("guest did not pass")
            finally:
                watchdog.cancel()
                if vm.poll() is None:
                    vm.terminate()


if __name__ == "__main__":
    run(Path(sys.argv[1]))
