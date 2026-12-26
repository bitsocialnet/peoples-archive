#!/bin/sh
# Run from the repository root on Apple silicon. All generated files go under local/.
set -eu
d=local/guest
mkdir -p "$d"
url=https://dl-cdn.alpinelinux.org/alpine/v3.25/releases/aarch64
test -f "$d/alpine.tar.gz" || curl -fsSL --max-filesize 4048131 "$url/alpine-minirootfs-3.25.1-aarch64.tar.gz" -o "$d/alpine.tar.gz"
test -f "$d/vmlinuz" || curl -fsSL --max-filesize 15000000 "$url/netboot/vmlinuz-virt" -o "$d/vmlinuz"
# Load Vellum only in the guest. The ARM GNU runtime is kept separate from musl Python.
test -f "$d/vellum.tar.gz" || curl -fsSL --max-filesize 10328376 https://github.com/francofgp/vellum/releases/download/v0.1.0/vellum-0.1.0-linux-arm64.tar.gz -o "$d/vellum.tar.gz"
local/lab-env/bin/python -IB - <<'PY'
from pathlib import Path
import zlib, struct, hashlib, subprocess, json
root = Path("local/guest")
for name, meta in json.loads(Path("handoff/guest/debian.json").read_bytes()).items():
    dest = root / (name + ".deb")
    if not dest.exists():
        subprocess.run(["curl", "-fsSL", "--max-filesize", "12000000", "--max-time", "50",
                        "https://deb.debian.org/debian/" + meta["path"], "-o", dest], check=True)
    if hashlib.sha256(dest.read_bytes()).hexdigest() != meta["sha256"]:
        raise ValueError(f"Unexpected {name} package")
data = (root / "vmlinuz").read_bytes()
if hashlib.sha256(data).hexdigest() != "76c75d9e2f489ff3616ab70108891d4a5966e5dd96065a4bd17f0738c213e85a":
    raise ValueError("Alpine v3.25 netboot changed. Review before using a newer kernel.")
offset, size = struct.unpack_from("<II", data, 8)
image = zlib.decompress(data[offset:offset+size], wbits=31)
if hashlib.sha256(image).hexdigest() != "9704c5270982d8e4fabf85a9aa3a0457c130c582be47ec1b8396e784486a779a":
    raise ValueError("Unexpected kernel image")
(root / "kernel").write_bytes(image)
PY
uv --cache-dir local/uv-cache python install --no-bin --install-dir "$d/python" cpython-3.12.16-linux-aarch64-musl
uv --cache-dir local/uv-cache pip install --target "$d/modules" --python-version 3.12 --python-platform aarch64-unknown-linux-musl --only-binary=:all: cryptography==50.0.1 base58==2.2.0 cbor2==6.3.0
swiftc -module-cache-path "$d/build-cache" handoff/guest/boot.swift -o "$d/boot"
codesign -s - --force --entitlements handoff/guest/virtualization.plist "$d/boot"
