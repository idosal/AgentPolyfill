"""List and call the installed Cards and Events tools in Claude Code without a model turn."""
import json
import os
from pathlib import Path
import runpy
import shutil
import subprocess
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ADAPTER = Path(__file__).resolve().parents[1]
REPO = ADAPTER.parents[2]
EVENTS = REPO / "polyfills/events/claude-code"
# The observer calls named tools through Claude's MCP client and waits for their results in a PTY.
DRIVER = runpy.run_path(str(EVENTS / "test/bundled-host.py"))
put = DRIVER["put"]


def check(root, server, requests):
    config, home, project = (root / item for item in ("config", "home", "project"))
    for path in [home, project, root / "temp"]:
        path.mkdir()
    claude = shutil.which("claude")
    if not claude:
        raise RuntimeError("Put claude on PATH.")
    native = Path(claude).resolve()
    if native.parent.name == "versions":
        installed = home / ".local/share/claude/versions" / native.name
        installed.parent.mkdir(parents=True)
        installed.symlink_to(native)
        executable = home / ".local/bin/claude"
        executable.parent.mkdir(parents=True)
        executable.symlink_to(installed)

    loopback = "http://127.0.0.1:1"
    key = DRIVER["KEY"]
    env = dict(PATH=os.environ["PATH"], HOME=str(home), CLAUDE_CONFIG_DIR=str(config), TERM="xterm-256color",
               TMPDIR=str(root / "temp"), CLAUDE_CODE_TMPDIR=str(root / "temp"), SHELL="/bin/sh",
               ANTHROPIC_API_KEY=key, ANTHROPIC_BASE_URL=loopback, HTTP_PROXY=loopback, HTTPS_PROXY=loopback,
               NO_PROXY="localhost,127.0.0.1", API_RETRY_MAX="0", DISABLE_TELEMETRY="1", DISABLE_AUTOUPDATER="1",
               CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC="1", CLAUDE_CODE_DISABLE_OFFICIAL_MARKETPLACE_AUTOINSTALL="1",
               USE_BUILTIN_RIPGREP="0", BUN_RUNTIME_TRANSPILER_CACHE_PATH="0", MCP_EVENTS_RELAY="off",
               MCP_EVENTS_RUNTIME=shutil.which("node"))
    put(config / ".claude.json", dict(hasCompletedOnboarding=True, theme="dark",
        customApiKeyResponses=dict(approved=[key[-20:]], rejected=[]),
        projects={str(project): dict(hasTrustDialogAccepted=True, hasCompletedProjectOnboarding=True)}))

    market = root / "market"
    owner = market / "weather"
    put(owner / ".claude-plugin/plugin.json", dict(name="weather", version="1.0.0"))
    shutil.copy(EVENTS / "test/fixture-events-server.ts", owner / "feed.ts")
    put(owner / ".mcp.json", {"mcpServers": {"feed": dict(command=env["MCP_EVENTS_RUNTIME"],
        args=["${CLAUDE_PLUGIN_ROOT}/feed.ts"], env=dict(FIXTURE_LOG=str(root / "feed.wire"),
        FIXTURE_UPSTREAM=str(root / "feed.jsonl")))}})
    origin = "http://127.0.0.1:" + str(server.server_port)
    subprocess.run(["node", str(REPO / "examples/plugin-with-polyfill/add-polyfill.cjs"), "--from", str(REPO),
                    "--plugin", str(owner), "--host", "claude-code", "events", "server-cards", "--origin", origin],
                   env=env, check=True, stdout=subprocess.DEVNULL)
    put(market / ".claude-plugin/marketplace.json", dict(name="local-cards", owner={"name": "local-cards"},
        plugins=[dict(name="weather", source="./weather")]))
    put(root / "observer/.claude-plugin/plugin.json", dict(name="observer", version="1.0.0"))
    put(root / "observer/hooks/hooks.json", {"modules": ["./register.ts"]})
    (root / "observer/hooks/register.ts").write_text(DRIVER["PROBE"])
    for args in [["--version"], ["plugin", "marketplace", "add", str(market)], ["plugin", "install", "weather@local-cards"]]:
        subprocess.run([claude, *args], cwd=project, env=env, check=True, timeout=30)

    discover = "cards_discover_mcp_servers"
    trace, (catalog, described) = DRIVER["session"](root, env, "cards", [
        ("weather", "list_event_types", {}), ("weather", discover, {"domain": origin})])
    names = {line.split("mcp__weather__", 1)[1].split()[0] for line in trace.splitlines()
             if "$.tool.register (weather): mcp__weather__" in line}
    assert names == {discover, "list_event_types", "watch_event", "unwatch_event", "list_watches", "get_event", "recent_events"}, names
    assert [s["server"] for s in json.loads(catalog.split("\n", 1)[1])["servers"]] == ["plugin:weather:feed"], catalog
    assert f"claude mcp add --transport http --scope local docs {origin}/mcp" in described, described
    assert "does not follow redirects" in described, described
    assert sorted(requests) == ["/", "/.well-known/ai-catalog.json", "/card"], requests
    print("Passed: Claude Code registered seven tools, listed only the owner's Events server, described its card and refused a redirect.")


class Site(BaseHTTPRequestHandler):
    def do_GET(self):
        self.server.requests.append(self.path)
        if self.path == "/":
            self.send_response(302)
            self.send_header("Location", "/redirect-target")
            self.end_headers()
            return
        origin = "http://127.0.0.1:" + str(self.server.server_port)
        routes = {
            "/.well-known/ai-catalog.json": dict(specVersion="1.0", entries=[dict(identifier="docs",
                type="application/mcp-server-card+json", url="/card")]),
            "/card": {"$schema": "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json",
                "name": "example/docs", "version": "1", "description": "Search the docs.",
                "remotes": [dict(type="streamable-http", url=origin + "/mcp")]},
        }
        self.send_response(200 if self.path in routes else 404)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(json.dumps(routes.get(self.path, {})).encode())

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="cards-claude-") as directory, ThreadingHTTPServer(("127.0.0.1", 0), Site) as site:
        site.requests = []
        thread = threading.Thread(target=site.serve_forever, daemon=True)
        thread.start()
        try:
            check(Path(directory).resolve(), site, site.requests)
        finally:
            site.shutdown()
            thread.join()
