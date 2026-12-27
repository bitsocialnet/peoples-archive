"""Only local nodes, disposable accounts and static builds. No public swarm."""
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import secrets
import select
import subprocess
import sys
import tempfile
from threading import Thread

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
BUILDS = ROOT / "local/cross"
sys.path.insert(0, str(ROOT / "handoff"))
from community import daemon, isolated, kubo
from reader import require
sys.path.pop(0)


def attach(home, others):
    for remote in others:
        address = next(line for line in kubo(remote, "id", "-f=<addrs>").decode().splitlines()
                       if line.startswith("/ip4/127.0.0.1/tcp/") and "/p2p/" in line)
        kubo(home, "swarm", "connect", address)


def check_private(home):
    active = kubo(home, "swarm", "peers").decode().splitlines()
    require(active and all(line.startswith("/ip4/127.0.0.1/") for line in active), "unexpected peers")


@contextmanager
def actor(home, swarm, peers, title=None, pseudonymous=False, question=False):
    mode = "community" if title else "node"
    with daemon(home, swarm) as api:
        attach(home, peers)
        args = ["node", str(HERE / "actor.ts"), mode, api, str(home / "data")]
        if title:
            args.extend([title, "per-post" if pseudonymous else "question" if question else "ordinary"])
        p = subprocess.Popen(args, cwd=ROOT, stdin=subprocess.PIPE, stdout=subprocess.PIPE, env=isolated(home))
        try:
            require(select.select([p.stdout], [], [], 40)[0], "no response from local actor")
            response = p.stdout.readline()
            require(response, f"{mode} exited at startup")
            yield json.loads(response)
            if peers:
                check_private(home)
        finally:
            try:
                p.communicate(input=b"stop\n", timeout=30)
            except subprocess.TimeoutExpired:
                p.kill()
                p.wait()
                raise RuntimeError(f"{mode} did not exit within 30 seconds")
            require(p.returncode == 0, f"{mode} exited with status {p.returncode}")


class Site(SimpleHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass


@contextmanager
def website(client):
    folder = BUILDS / client / "build"
    require((folder / "index.html").is_file(), "build both clients first")
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Site, directory=str(folder))) as site:
        thread = Thread(target=site.serve_forever, daemon=True)
        thread.start()
        try:
            yield f"http://127.0.0.1:{site.server_port}/"
        finally:
            site.shutdown()
            thread.join(4)


@contextmanager
def browser(client, rpc):
    """Use the clients' shared browser lock. Only the ephemeral account's node is provisioned."""
    session = "pa-" + secrets.token_hex(5)
    wrapper = BUILDS / client / "scripts/pw-session.sh"
    with tempfile.TemporaryDirectory() as temp, website(client) as origin:
        config = Path(temp) / "browser.json"
        config.write_text(json.dumps({"browser": {"contextOptions": {"serviceWorkers": "block"},
            "launchOptions": {"args": ["--disable-background-networking", "--disable-sync",
                                       "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"]}}}))
        script = Path(temp) / "node.js"
        script.write_text("window.defaultPkcOptions = " + json.dumps({"pkcRpcClientsOptions": [rpc]}) +
                          f";localStorage.setItem('{client}:pure-p2p-browser-enabled','false');")

        def command(*args, timeout=55):
            r = subprocess.run(args, cwd=temp, timeout=timeout, text=True, capture_output=True)
            out = (r.stdout + r.stderr).replace(rpc, "[lab node]")
            if r.returncode or "### Error" in out:
                raise RuntimeError(out.split("### Ran Playwright code")[0][:850])
            return out

        def run(js):
            raw = command("playwright-cli", "-s=" + session, "run-code", js)
            value = raw.split("### Result\n")[-1].split("\n###")[0].strip()
            try:
                return json.loads(value)
            except ValueError as exc:
                raise RuntimeError("Unexpected browser response " + raw[-720:]) from exc

        command(wrapper, "open", "--wait=30", session, "about:blank", "--browser=chrome", "--config=" + str(config),
                timeout=80)
        try:
            endpoint = rpc.rsplit("/", 1)[0] + "/"
            run("""async page => {
                const ctx=page.context();
                await ctx.route('**/*', route => route.request().url().startsWith(%s)
                    ? route.continue() : route.abort('blockedbyclient'));
                await ctx.routeWebSocket('**/*', socket => {
                    if (socket.url().startsWith(%s)) socket.connectToServer();
                    else socket.close();
                });
                await ctx.addInitScript({path:%s});
                return true;
            }""" % tuple(json.dumps(item) for item in (origin, endpoint, str(script))))
            yield origin, run
        finally:
            command(wrapper, "close", session, timeout=35)
