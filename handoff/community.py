"""Send a signed head through a disposable private Bitsocial community. No public swarm."""
import base64
from contextlib import contextmanager, ExitStack
import json
import os
from pathlib import Path
import re
import secrets
import select
import signal
import subprocess
import sys
import tempfile
import time

from reader import compact, digest, require, snapshot, verify, verify_record

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "handoff/community.mjs"


def isolated(home):
    return {"HOME": str(home), "PATH": os.environ["PATH"], "IPFS_PATH": str(home / "ipfs"),
            "LIBP2P_FORCE_PNET": "1", "LIBP2P_TCP_MUX": "false", "IPFS_CHECK_UPDATE": "false",
            **{k: os.environ[k] for k in ("TMPDIR", "PKC_ROOT", "MODELSWARM_ROOT") if k in os.environ}}


def kubo(home, *args, data=None):
    return subprocess.check_output(["ipfs", *args], env=isolated(home), input=data, timeout=16)


@contextmanager
def daemon(home, private):
    home.mkdir()
    kubo(home, "--offline", "init", "--empty-repo", "--profile=test")
    repo = home / "ipfs"
    (repo / "swarm.key").write_text("/key/swarm/psk/1.0.0/\n/base16/\n" + private + "\n")
    cfg = json.loads((repo / "config").read_bytes())
    require(cfg["Bootstrap"] == [] and not cfg["Discovery"]["MDNS"]["Enabled"], "discovery enabled")
    require(cfg["Routing"]["DelegatedRouters"] == [] and cfg["Swarm"]["DisableNatPortMap"], "routing")
    require(cfg["Addresses"]["Swarm"] == ["/ip4/127.0.0.1/tcp/0"] and
            all(cfg["Addresses"][key] == "/ip4/127.0.0.1/tcp/0" for key in ("API", "Gateway")), "listeners")
    cfg["Pubsub"]["Enabled"] = True
    cfg.setdefault("Ipns", {})["UsePubsub"] = True
    cfg["Swarm"]["RelayClient"]["Enabled"] = False
    (repo / "config").write_text(json.dumps(cfg))
    process = subprocess.Popen(["ipfs", "daemon", "--routing=dhtserver"], env=isolated(home),
                               stdout=subprocess.DEVNULL)
    try:
        for _ in range(120):
            if (repo / "api").is_file() or process.poll() is not None:
                break
            time.sleep(0.1)
        require((repo / "api").is_file(), "private Kubo API failed to start")
        match = re.fullmatch(r"/ip4/127\.0\.0\.1/tcp/(\d+)", (repo / "api").read_text().strip())
        require(match and process.poll() is None, "Kubo failed to bind to loopback")
        yield f"http://127.0.0.1:{match[1]}/api/v0"
    finally:
        if process.poll() is None:
            process.send_signal(signal.SIGINT)
        try:
            process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()


def raw_cid(sha):
    # CIDv1, raw codec, sha2-256. Kubo independently returns this ID on every put.
    return "b" + base64.b32encode(bytes.fromhex("01551220" + sha)).decode().lower().rstrip("=")


def rebuild(peer, raw):
    reverse = []
    for _ in range(16):
        _, _, header = verify_record(raw)
        data = kubo(peer, "block", "get", raw_cid(header["sha256"]))
        require(digest(data) == header["sha256"], "snapshot block mismatch")
        reverse.append(dict(record=raw, rows=[json.loads(line) for line in data.splitlines()]))
        if not header["parent"]:
            return compact(list(reversed(reverse))).encode()
        raw = kubo(peer, "block", "get", raw_cid(header["parent"])).decode()
    raise ValueError("history limit")


def roundtrip(bundle, policy):
    verify(bundle, policy)
    chain = json.loads(bundle)
    with tempfile.TemporaryDirectory() as temp, ExitStack() as stack:
        host, peer = Path(temp) / "host", Path(temp) / "reader"
        private = secrets.token_hex(32)
        api1 = stack.enter_context(daemon(host, private))
        api2 = stack.enter_context(daemon(peer, private))
        addr = next(line for line in kubo(host, "id", "-f=<addrs>").decode().splitlines()
                    if line.startswith("/ip4/127.0.0.1/tcp/") and "/p2p/" in line)
        kubo(peer, "swarm", "connect", addr)
        for part in chain:
            for data in (part["record"].encode(), snapshot(part["rows"])):
                cid = kubo(host, "block", "put", "--pin", "--cid-codec=raw", "-", data=data).decode().strip()
                require(cid == raw_cid(digest(data)), "unexpected raw CID")
        announcement = host / "announcement.json"
        announcement.write_text(chain[-1]["record"])
        hub = subprocess.Popen(["node", SCRIPT, "serve", api1, host / "hub", announcement],
                               env=isolated(host), cwd=ROOT, stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        try:
            require(select.select([hub.stdout], [], [], 55)[0], "no community response")
            address = hub.stdout.readline().decode().strip()
            require(re.fullmatch(r"12D3KooW[1-9A-HJ-NP-Za-km-z]{44}", address), "no local community key")
            raw = subprocess.check_output(["node", SCRIPT, "discover", api2, peer / "observer", address],
                                          env=isolated(peer), cwd=ROOT, timeout=50).decode()
            recovered = rebuild(peer, raw)
            require(recovered == bundle, "history changed during delivery")
            for node in (host, peer):
                connections = kubo(node, "swarm", "peers").decode().splitlines()
                require(len(connections) == 1 and connections[0].startswith("/ip4/127.0.0.1/"), "peer scope")
            print("PKC discovered", address, len(chain), "revisions", len(recovered), "bytes via private IPFS")
        finally:
            if hub.poll() is None:
                try:
                    hub.communicate(input=b"stop\n", timeout=10)
                except subprocess.TimeoutExpired:
                    hub.kill()
                    hub.wait()
        require(hub.returncode == 0, "community shutdown")
    require(not host.exists() and not peer.exists(), "community data still present")
    return recovered, address


if __name__ == "__main__":
    replay = Path(sys.argv[1])
    choice = json.loads((replay / "reader-choice.json").read_bytes())
    earlier, a = roundtrip((replay / "before/history.json").read_bytes(), choice)
    _, old = verify(earlier, choice)
    later, b = roundtrip((replay / "after/history.json").read_bytes(), choice)
    _, head = verify(later, choice, old)
    require(a != b, "expected replacement hub")
    print("PASS  replacement community, same original records, accepted head", head)
