"""Exercise the installed ARD and Events copies in Claude Code without a model turn."""
import fcntl
import json
import os
from pathlib import Path
import pty
import re
import select
import shutil
import signal
import struct
import subprocess
import tempfile
import termios
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = Path(__file__).resolve().parents[4]
EVENTS = ROOT / "polyfills/events/claude-code"
ADAPTER = Path(__file__).resolve().parents[1]
KEY = "sk-ant-local-placeholder-for-ard-only"
OBSERVER = """
export const register = (on) => {
  on('session.start', {}, async ($, e, next) => {
    const started = await next(e)
    $.clock.after(100, async () => {
      try {
        const prefix = 'mcp__weather__'
        const listed = async () => (await $.tool.list()).map(t => t.name).filter(n => n.startsWith(prefix)).sort()
        let names = []
        for (let retry = 0; retry < 300; retry++) {
          names = await listed()
          if (names.length === 8) break
          await $.clock.sleep(100)
        }
        $.ui.log('INVENTORY ' + JSON.stringify(names), { to: 'debug' })
        async function call(tool, args) {
          for (let retry = 0; ; retry++) {
            try { return (await $.mcp.call('weather', tool, args)).content[0].text }
            catch (error) {
              if (!String(error).includes('no connected MCP tool') || retry === 30) throw error
              await $.clock.sleep(100)
            }
          }
        }
        const events = await call('list_event_types', {})
        const discover = await call('ard_copy_discover', { domain: await $.env.get('ARD_TEST_ORIGIN') })
        const declined = await call('ard_copy_search', { query: 'declined words' })
        $.ui.log('DECLINED ' + declined, { to: 'debug' })
        await $.clock.sleep(400)
        const accepted = await call('ard_copy_search', { query: 'approved words' })
        $.ui.log('ANSWERS ' + JSON.stringify({events, discover, declined, accepted}), { to: 'debug' })
      } catch (error) { $.ui.log('TEST-ERROR ' + String(error), { to: 'debug' }) }
    })
    return started
  })
}
"""


def put(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value))


class Site(BaseHTTPRequestHandler):
    def reply(self, status, body):
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(json.dumps(body).encode())

    def do_GET(self):
        self.server.requests.append(("GET", self.path))
        if self.path == "/.well-known/ard.json":
            self.reply(200, {"entries": [{"identifier": "urn:air:local:mcp:docs",
                "type": "application/mcp-server-card+json", "url": "/card"}]})
        elif self.path == "/card":
            self.reply(200, {"$schema": "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json",
                "name": "local/docs", "version": "1", "description": "Local documentation.",
                "remotes": [{"type": "streamable-http", "url": self.server.origin + "/mcp"}]})
        else:
            self.reply(404, {})

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        self.server.requests.append(("POST", self.path, body["query"]["text"]))
        self.reply(200, {"results": [], "referrals": [{"url": self.server.origin + "/referral"}]})

    def log_message(self, *args):
        pass


def terminal(root, env, origin):
    log = root / "claude.log"
    argv = ["claude", "--plugin-dir", str(root / "observer"), "--debug-file", str(log)]
    pid, fd = pty.fork()
    if pid == 0:
        fcntl.ioctl(0, termios.TIOCSWINSZ, struct.pack("HHHH", 52, 160, 0, 0))
        os.chdir(root / "project")
        os.execvpe("claude", argv, env)
    screen = b""
    steps = [(b"TurnonARDforweather?", b"2.Turnon", True),
             (b"declinedwords", b"2.Sendsearch", False), (b"approvedwords", b"2.Sendsearch", True)]
    step = 0
    try:
        deadline = time.monotonic() + 45
        while time.monotonic() < deadline:
            if select.select([fd], [], [], .1)[0]:
                data = os.read(fd, 65536)
                screen = (screen + data)[-65536:]
                if b"\x1b[6n" in data:
                    os.write(fd, b"\x1b[1;1R")
                if b"\x1b[c" in data:
                    os.write(fd, b"\x1b[?62;c")
            visible = re.sub(rb"\x1b\[[0-?]*[ -/]*[@-~]", b"", screen)
            compact = re.sub(rb"\s+", b"", visible)
            trace = log.read_text() if log.exists() else ""
            if "): TEST-ERROR " in trace:
                raise AssertionError(trace.split("): TEST-ERROR ")[-1][:300] + "\n" + visible.decode(errors="replace")[-1200:] + "\n" +
                                     "\n".join(line[-350:] for line in trace.splitlines() if any(w in line for w in
                                         ["INVENTORY", "could not", "hook skipped", "ARD preference", "tool.register (weather)"]))[-2200:])
            if step < len(steps):
                prompt, second, yes = steps[step]
                if prompt in compact and second in compact:
                    if step == 0:
                        assert b"1.Notnow" in compact and "$.tool.register (weather): mcp__weather__ard_copy_" not in trace
                    else:
                        assert (origin + "/registry/search").encode() in compact
                    time.sleep(.3)
                    if yes:
                        os.write(fd, b"\x1b[B")
                        time.sleep(.15)
                    os.write(fd, b"\r")
                    screen = b""
                    step += 1
            if "): ANSWERS " in trace:
                assert step == len(steps)
                inventory = json.loads(trace.split("): INVENTORY ", 1)[1].splitlines()[0])
                answers = json.loads(trace.split("): ANSWERS ", 1)[1].splitlines()[0])
                return inventory, answers
        raise AssertionError(f"Claude Code timed out at dialog {step}\n" + compact.decode(errors="replace")[-2500:] + "\n" +
                             "\n".join(line[-400:] for line in trace.splitlines() if any(
                                 w in line for w in ["hook skipped", "did not load", "INVENTORY", "could not", "DECLINED", "AskUserQuestion", "ard_copy_search answered"]))[-2500:])
    finally:
        os.close(fd)
        os.kill(pid, signal.SIGTERM)
        for _ in range(40):
            if os.waitpid(pid, os.WNOHANG)[0]:
                break
            time.sleep(.05)
        else:
            os.kill(pid, signal.SIGKILL)
            os.waitpid(pid, 0)


def typecheck(root, owner):
    # Claude emits its installed API declarations beside the loaded observer.
    types = root / "observer/.claude-plugin/types"
    tsconfig = root / "tsconfig.json"
    put(tsconfig, {
        "extends": str(types / "tsconfig.json"),
        "compilerOptions": {"allowImportingTsExtensions": True, "lib": ["es2023", "dom", "dom.iterable"],
            "typeRoots": [str(types), str(EVENTS / "node_modules/@types")],
            "types": ["claude-code", "claude-code-tools", "claude-code-mcp", "node"]},
        "include": [str(ADAPTER / pattern) for pattern in ("src/**/*.ts", "mod/hooks/**/*.ts", "mod/tests/**/*.ts")]
                   + [str(owner / "hooks/register-polyfills.ts")],
    })
    subprocess.run([str(EVENTS / "node_modules/.bin/tsc"), "-p", str(tsconfig)], check=True)


def check(root, site):
    config, home, project, temp = (root / n for n in ("config", "home", "project", "temp"))
    for path in (home, project, temp):
        path.mkdir()
    native = Path(shutil.which("claude") or "claude").resolve(strict=True)
    if native.parent.name == "versions":
        installed = home / ".local/share/claude/versions" / native.name
        installed.parent.mkdir(parents=True)
        installed.symlink_to(native)
        binary = home / ".local/bin/claude"
        binary.parent.mkdir(parents=True)
        binary.symlink_to(installed)
    proxy = "http://127.0.0.1:1"
    env = dict(HOME=str(home), CLAUDE_CONFIG_DIR=str(config), TMPDIR=str(temp), CLAUDE_CODE_TMPDIR=str(temp),
               PATH=os.environ["PATH"], SHELL="/bin/sh", TERM="xterm-256color", ANTHROPIC_API_KEY=KEY,
               ANTHROPIC_BASE_URL=proxy, HTTPS_PROXY=proxy, HTTP_PROXY=proxy, NO_PROXY="127.0.0.1,localhost",
               DISABLE_TELEMETRY="1", DISABLE_AUTOUPDATER="1", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC="1",
               CLAUDE_CODE_DISABLE_OFFICIAL_MARKETPLACE_AUTOINSTALL="1", BUN_RUNTIME_TRANSPILER_CACHE_PATH="0",
               USE_BUILTIN_RIPGREP="0", MCP_EVENTS_RUNTIME=shutil.which("node"), MCP_EVENTS_RELAY="off",
               ARD_DISCOVERY_REGISTRY=site.origin + "/personal", ARD_TEST_ORIGIN=site.origin)
    put(config / ".claude.json", dict(hasCompletedOnboarding=True, theme="dark",
        customApiKeyResponses=dict(approved=[KEY[-20:]], rejected=[]),
        projects={str(project): dict(hasTrustDialogAccepted=True, hasCompletedProjectOnboarding=True)}))
    market = root / "market"
    owner = market / "weather"
    put(owner / ".claude-plugin/plugin.json", {"name": "weather", "version": "1.0.0"})
    shutil.copy(EVENTS / "test/fixture-events-server.ts", owner / "feed.ts")
    put(owner / ".mcp.json", {"mcpServers": {"feed": dict(command=env["MCP_EVENTS_RUNTIME"],
        args=["${CLAUDE_PLUGIN_ROOT}/feed.ts"], env=dict(FIXTURE_LOG=str(root / "feed.wire"),
        FIXTURE_UPSTREAM=str(root / "feed.jsonl")))}})
    subprocess.run(["node", str(ROOT / "examples/plugin-with-polyfill/add-polyfill.cjs"), "--from", str(ROOT),
                    "--plugin", str(owner), "--host", "claude-code", "events", "ard", "--origin", site.origin,
                    "--registry", site.origin + "/registry"], env=env, check=True, stdout=subprocess.DEVNULL)
    settings = owner / "vendor/ard/bundle.json"
    put(settings, {**json.loads(settings.read_text()), "ask": False})
    put(market / ".claude-plugin/marketplace.json", dict(name="local-ard", owner={"name": "fixture"},
        plugins=[dict(name="weather", source="./weather")]))
    put(root / "observer/.claude-plugin/plugin.json", dict(name="observer", version="1.0.0"))
    put(root / "observer/hooks/hooks.json", {"modules": ["./register.ts"]})
    (root / "observer/hooks/register.ts").write_text(OBSERVER)
    for args in [["--version"], ["plugin", "marketplace", "add", str(market)], ["plugin", "install", "weather@local-ard"]]:
        subprocess.run(["claude", *args], cwd=project, env=env, check=True, timeout=30)
    names, answers = terminal(root, env, site.origin)
    assert names == sorted("mcp__weather__" + name for name in ("list_event_types", "watch_event", "unwatch_event",
        "list_watches", "get_event", "recent_events", "ard_copy_discover", "ard_copy_search")), names
    assert [r["server"] for r in json.loads(answers["events"].split("\n", 1)[1])["servers"]] == ["plugin:weather:feed"]
    assert "claude mcp add" in answers["discover"] and "local/docs" in answers["discover"], answers
    assert "Nothing was sent" in answers["declined"] and "/referral" in answers["accepted"], answers
    assert sorted(site.requests) == sorted([("GET", p) for p in ("/", "/.well-known/ard.json", "/.well-known/ai-catalog.json", "/card")]
                                           + [("POST", "/registry/search", "approved words")]), site.requests
    typecheck(root, owner)
    print("Passed: strict typecheck, eight tools, fixed startup question, checked card, declined search, one approved POST, no referral request.")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="ard-claude-") as directory, ThreadingHTTPServer(("127.0.0.1", 0), Site) as site:
        site.requests = []
        site.origin = f"http://127.0.0.1:{site.server_port}"
        thread = threading.Thread(target=site.serve_forever, daemon=True)
        thread.start()
        try:
            check(Path(directory).resolve(), site)
        finally:
            site.shutdown()
            thread.join()
