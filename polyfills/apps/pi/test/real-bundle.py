"""Install a local owner into real Pi. Observe native initialize and tool discovery without a model."""
import fcntl
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import pty
import select
import shutil
import signal
import struct
import subprocess
import tempfile
import termios
import threading
import time

adapter = Path(__file__).resolve().parents[1]
cli = Path(os.environ.get("PI_TEST_CLI", adapter.parents[1] /
    "events/pi/node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js")).resolve()
node = shutil.which("node")
manifest = json.loads((adapter / "bundle-manifest.json").read_text())
seen = {}


class Mcp(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        msg = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if "id" not in msg:
            self.send_response(202)
            self.end_headers()
            return
        if msg["method"] == "initialize":
            seen.setdefault(self.path, []).append(msg["params"]["capabilities"])
            result = {"protocolVersion": "2025-11-25", "capabilities": {"tools": {}},
                      "serverInfo": {"name": "loopback", "version": "1"}}
        elif msg["method"] == "tools/list":
            result = {"tools": [{"name": key, "inputSchema": {"type": "object"}, "_meta": {
                "ui": {"visibility": vis}}} for key, vis in [("model", ["model"]), ("panel", ["app"])]]}
        else:
            raise AssertionError(msg["method"])
        body = json.dumps({"jsonrpc": "2.0", "id": msg["id"], "result": result}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def run(home, origin, shadow, full=None, full_first=False):
    agent = home / "agent"
    agent.mkdir(parents=True)
    owner = home / "alpha"
    folder = owner / manifest["folder"]
    for f in manifest["files"]:
        target = folder / f["to"]
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(adapter / f["from"], target)
    a = {"type": "http", "url": origin + "/a", "exposure": "direct"}
    b = {**a, "url": origin + "/b"}
    configs = {"b": b}
    if shadow:
        configs["a"] = a  # Identical name, URL and config, but Pi's winning entry is personal.
    (agent / "mcp.json").write_text(json.dumps({"mcpServers": configs}))
    inventory = home / "tools.json"
    (owner / "server.js").write_text("""
        import { writeFileSync } from 'node:fs';
        export default pi => {
            pi.registerMcpServer('a', CONFIG);
            pi.on('session_start', () => {
                const timer = setInterval(() => {
                    const tools = pi.getAllTools().filter(t => t.exposure !== 'hidden').map(t => t.name);
                    if (!tools.includes('mcp__a__model') || !tools.includes('mcp__b__model')) return;
                    clearInterval(timer);
                    writeFileSync(FILE, JSON.stringify({tools,
                        scoped: !!globalThis[Symbol.for('agentpolyfill.pi.apps.routing.v1')]}));
                }, 40);
            });
        };""".replace("CONFIG", json.dumps(a)).replace("FILE", json.dumps(str(inventory))))
    op, = manifest["entry"]["json"]
    ext = op["append"].replace("{folder}", manifest["folder"])
    (owner / "package.json").write_text(json.dumps({"name": "alpha", "version": "1.0.0", "type": "module",
        "keywords": ["pi-package"], "pi": {"extensions": ["./server.js", ext]}}))
    env = {"PATH": os.environ["PATH"], "HOME": str(home), "PI_CODING_AGENT_DIR": str(agent),
           "TERM": "xterm-256color", "PI_SKIP_VERSION_CHECK": "1", "NODE_DISABLE_COMPILE_CACHE": "1"}
    packages = [full, owner] if full_first else [owner, full]
    for package in filter(None, packages):
        subprocess.run([node, cli, "install", str(package)], cwd=home, env=env, check=True, capture_output=True, timeout=30)
    master, slave = pty.openpty()
    fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", 30, 100, 0, 0))

    def terminal():
        os.setsid()
        fcntl.ioctl(0, termios.TIOCSCTTY, 0)

    proc = subprocess.Popen([node, cli, "--offline", "--no-session"], cwd=home, env=env, stdin=slave,
                            stdout=slave, stderr=slave, preexec_fn=terminal)
    os.close(slave)
    screen = bytearray()
    try:
        end = time.monotonic() + 25
        while not inventory.exists() and proc.poll() is None and time.monotonic() < end:
            if select.select([master], [], [], .15)[0]:
                data = os.read(master, 65536)
                screen.extend(data)
                if b"\x1b[6n" in data:
                    os.write(master, b"\x1b[1;1R")
                if b"\x1b[c" in data:
                    os.write(master, b"\x1b[?1;2c")
        assert inventory.exists(), screen[-5000:].decode(errors="replace")
        observation = json.loads(inventory.read_text())
        tools = observation["tools"]
        assert ("apps_alpha_open_mcp_app" in tools) == (full is None), tools
        assert ("open_mcp_app" in tools) == bool(full), tools
        if full:
            # The released adapter writes only its v2 bridge if it loads first.
            assert observation["scoped"] != full_first, observation
        assert ("mcp__a__panel" in tools) == (shadow and not full), tools
        assert ("mcp__b__panel" in tools) == (not full), tools
        for server, expected in [("/a", bool(full) or not shadow), ("/b", bool(full))]:
            assert len(seen.get(server, [])) == 1, seen
            capability = seen[server][0].get("extensions", {}).get("io.modelcontextprotocol/ui")
            assert capability == ({"mimeTypes": ["text/html;profile=mcp-app"]} if expected else None), seen
    finally:
        if proc.poll() is None:
            os.killpg(proc.pid, signal.SIGTERM)
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            os.killpg(proc.pid, signal.SIGKILL)
            proc.wait()
        os.close(master)


with ThreadingHTTPServer(("127.0.0.1", 0), Mcp) as server, tempfile.TemporaryDirectory(prefix="pi-apps-bundle-") as root:
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        for shadow in [False, True]:
            seen.clear()
            run(Path(root) / str(shadow), "http://127.0.0.1:" + str(server.server_port), shadow)
            print("PASS", "personal shadow beside personal B" if shadow else "declared A beside personal B")
        if os.environ.get("PI_APPS_RELEASE_PACKAGE"):
            full = Path(os.environ["PI_APPS_RELEASE_PACKAGE"]).resolve()
            for full_first in [True, False]:
                seen.clear()
                run(Path(root) / ("release-" + str(full_first)), "http://127.0.0.1:" + str(server.server_port),
                    False, full=full, full_first=full_first)
                print("PASS released full", "first" if full_first else "after copy")
    finally:
        server.shutdown()
