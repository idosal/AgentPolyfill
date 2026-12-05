"""Exercise installed Events plugins in an isolated Claude Code terminal session."""
import json
import os
from pathlib import Path
import pty
import select
import shutil
import signal
import subprocess
import tempfile
import time

ADAPTER = Path(__file__).resolve().parents[1]
OWNERS = ("weather", "ships")
KEY = "sk-ant-local-placeholder-for-events-only"
PROBE = r"""
export const register = (on) => {
  let delivery
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    $.clock.after(1200, async () => {
      try {
        for (const [owner, tool, args] of JSON.parse(await $.env.get('CHECK_CALLS'))) {
          const result = tool === 'help'
            ? { content: [{ text: (await $.command.run({ command: owner + '-events', args: 'help' })).text }] }
            : await $.mcp.call(owner, tool, args)
          $.ui.log('CHECK ' + JSON.stringify({owner, tool, args, result}), {to: 'debug'})
        }
        $.ui.log('COMPLETE', {to: 'debug'})
        const owner = await $.env.get('CHECK_EMITTER')
        if (owner) {
          while (!delivery) await $.clock.sleep(100)
          const call = async (tool, args) => (await $.mcp.call(owner, tool, args)).content[0].text
          const id = delivery.match(/get_event (e[0-9]+)/)[1]
          const recent = await call('recent_events', {})
          const fetched = await call('get_event', { id })
          if (!fetched.includes('\n\n')) throw new Error(fetched)
          const record = JSON.parse(fetched.split('\n\n')[1])
          const stopped = owner === 'ships' ? await call('unwatch_event', { watch: record.watch }) : ''
          $.ui.log('DELIVERY ' + JSON.stringify([owner, delivery, recent, record, stopped]), {to: 'debug'})
        }
      } catch (err) { $.ui.log('CHECK-ERROR ' + String(err), {to: 'debug'}) }
    })
    return started
  })
  on('prompt.submit', async ($, e, next) => {
    if (e.origin?.kind === 'plugin' && e.origin.name === await $.env.get('CHECK_EMITTER')) delivery = e.text
    return next(e)
  })
}
"""


def put(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value))


def session(root, env, label, calls, emit=None, **settings):
    log = root / (label + ".log")
    argv = ["claude", "--plugin-dir", str(root / "observer"), "--debug-file", str(log)]
    pid, fd = pty.fork()
    if pid == 0:
        os.chdir(root / "project")
        os.execvpe("claude", argv, dict(env, CHECK_CALLS=json.dumps(calls), CHECK_EMITTER=emit or "", **settings))
    sent = False
    try:
        deadline = time.monotonic() + 25
        while time.monotonic() < deadline:
            if select.select([fd], [], [], .15)[0]:
                data = os.read(fd, 65536)
                if b"\x1b[6n" in data:
                    os.write(fd, b"\x1b[1;1R")
                if b"\x1b[c" in data:
                    os.write(fd, b"\x1b[?62;c")
            text = log.read_text() if log.exists() else ""
            if "): CHECK-ERROR" in text:
                raise AssertionError(text.split("): CHECK-ERROR")[-1][:400])
            if "): COMPLETE" not in text:
                continue
            if emit and not sent:
                if '"method":"events/stream"' not in (root / (emit + ".wire")).read_text():
                    continue
                with (root / (emit + ".jsonl")).open("a") as events:
                    events.write(json.dumps(dict(eventId=label, name="ticket.created", timestamp=time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), data={"ticketId": emit})) + "\n")
                sent = True
            if not emit or '): DELIVERY ["' + emit + '","[' + emit + ']' in text:
                break
        else:
            raise AssertionError(label + " timed out: " + "\n".join(line[-300:] for line in text.splitlines() if "CHECK " in line or "hook skipped" in line or "did not load" in line)[-2400:])
        results = [json.loads(line.split("): CHECK ", 1)[1]) for line in text.splitlines() if "): CHECK " in line]
        assert len(results) == len(calls)
        if emit:
            delivery = next(json.loads(line.split("): DELIVERY ", 1)[1]) for line in text.splitlines() if "): DELIVERY " in line)
            owner, wake, recent, record, stopped = delivery
            assert owner == emit and wake.startswith("[" + owner + "]") and recent.startswith("[" + owner + "]")
            assert record["server"] == "plugin:" + owner + ":feed" and record["data"]["ticketId"] == owner
            if owner == "ships":
                assert stopped.startswith("Stopped " + record["watch"] + " ")
        return text, [r["result"]["content"][0]["text"] for r in results]
    finally:
        os.close(fd)
        os.kill(pid, signal.SIGTERM)
        for _ in range(30):
            if os.waitpid(pid, os.WNOHANG)[0]:
                break
            time.sleep(.05)
        else:
            os.kill(pid, signal.SIGKILL)
            os.waitpid(pid, 0)


def check(root):
    market = root / "market"
    config = root / "config"
    project = root / "project"
    project.mkdir()
    (root / "home").mkdir()
    env = dict(PATH=os.environ["PATH"], HOME=str(root / "home"), CLAUDE_CONFIG_DIR=str(config),
               CLAUDE_CODE_TMPDIR=str(root / "temp"), TERM="xterm-256color", SHELL="/bin/sh",
               DISABLE_AUTOUPDATER="1", DISABLE_TELEMETRY="1", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC="1",
               CLAUDE_CODE_DISABLE_OFFICIAL_MARKETPLACE_AUTOINSTALL="1", ANTHROPIC_API_KEY=KEY,
               HTTP_PROXY="http://127.0.0.1:1", HTTPS_PROXY="http://127.0.0.1:1", NO_PROXY="localhost,127.0.0.1",
               ANTHROPIC_BASE_URL="http://127.0.0.1:1", MCP_EVENTS_RELAY="off", API_RETRY_MAX="0")
    def cli(*args):
        subprocess.run(["claude", *args], cwd=project, env=env, check=True, timeout=30)

    def fixture(owner, path):
        return dict(command=shutil.which("node"), args=[str(path)], env=dict(FIXTURE_UPSTREAM=str(root / (owner + ".jsonl")), FIXTURE_LOG=str(root / (owner + ".wire"))))

    put(config / ".claude.json", dict(hasCompletedOnboarding=True, theme="dark", customApiKeyResponses=dict(approved=[KEY[-20:]], rejected=[]),
        projects={str(project): dict(hasTrustDialogAccepted=True, hasCompletedProjectOnboarding=True)},
        mcpServers={"personal": fixture("personal", ADAPTER / "test/fixture-events-server.ts")}))
    for owner in OWNERS:
        plugin = market / owner
        bundle = plugin / ("vendor/monitor" if owner == "weather" else "integrations/deep/events")
        (bundle / "hooks").mkdir(parents=True)
        for name in ["bundled.ts", "tools.ts", "runtime.ts"]:
            shutil.copy(ADAPTER / "mod/hooks" / name, bundle / "hooks")
        shutil.copytree(ADAPTER / "mod/dist", bundle / "dist")
        for path in [ADAPTER / "mod/THIRD_PARTY_LICENSES.txt", ADAPTER.parents[2] / "LICENSE"]:
            shutil.copy(path, bundle)
        manifest = dict(name=owner, version="1.0.0")
        servers = {"feed": fixture(owner, "${CLAUDE_PLUGIN_ROOT}/fixture.ts")}
        if owner == "weather":
            put(plugin / ".mcp.json", {"mcpServers": servers})
        else:
            manifest["mcpServers"] = servers
        put(plugin / ".claude-plugin/plugin.json", manifest)
        shutil.copy(ADAPTER / "test/fixture-events-server.ts", plugin / "fixture.ts")
        entry = "../" + str(bundle.relative_to(plugin)) + "/hooks/bundled"
        put(plugin / "hooks/hooks.json", {"modules": [entry + ".ts" if owner == "weather" else "./register.ts"]})
        if owner == "ships":
            (plugin / "hooks/register.ts").write_text("import { register as events } from '" + entry + "'\nexport const register = (on) => { events(on) }\n")
    shutil.copytree(ADAPTER / "mod", market / "mcp-events", ignore=shutil.ignore_patterns("node_modules", ".test-state", ".wrangler", "types", "tsconfig.json"))
    put(market / ".claude-plugin/marketplace.json", dict(name="local-events", owner={"name": "local-events"}, plugins=[dict(name=p, source="./" + p) for p in (*OWNERS, "mcp-events")]))
    put(root / "observer/.claude-plugin/plugin.json", dict(name="observer", version="1.0.0"))
    put(root / "observer/hooks/hooks.json", {"modules": ["./register.ts"]})
    (root / "observer/hooks/register.ts").write_text(PROBE)
    cli("--version")
    cli("plugin", "marketplace", "add", str(market))
    for owner in OWNERS:
        cli("plugin", "install", owner + "@local-events")
    ambient = root / "ambient.json"
    put(ambient, {"mcpServers": {"personal": fixture("personal", ADAPTER / "test/fixture-events-server.ts")}})
    calls = []
    for owner in OWNERS:
        calls.extend([(owner, "list_event_types", {}), (owner, "watch_event", {"server": "personal", "event": "ticket.created"}),
                      (owner, "watch_event", {"server": "plugin:" + owner + ":feed", "event": "ticket.created"}), (owner, "help", {})])
    text, answers = session(root, env, "bundled", calls, emit="weather", MCP_EVENTS_CONFIG=str(ambient), MCP_EVENTS_STATE=str(root / "shared"))
    for i, owner in enumerate(OWNERS):
        assert [s["server"] for s in json.loads(answers[i*4].split("\n", 1)[1])["servers"]] == ["plugin:" + owner + ":feed"]
        assert "no MCP server" in answers[i*4+1] and "[" + owner + "]" in answers[i*4+2]
        assert "/" + owner + "-events setup" in answers[i*4+3]
        for tool in ["list_event_types", "watch_event", "unwatch_event", "list_watches", "get_event", "recent_events"]:
            assert "$.tool.register (" + owner + "): mcp__" + owner + "__" + tool + " " in text
    assert not (root / "shared").exists()
    assert '"method":"events/list"' not in (root / "personal.wire").read_text()
    cli("plugin", "install", "mcp-events@local-events")
    text, answers = session(root, env, "full", [("mcp-events", "list_event_types", {}), ("mcp-events", "watch_event", calls[2][2])])
    assert sorted(s["server"] for s in json.loads(answers[0].split("\n", 1)[1])["servers"]) == ["personal", "plugin:ships:feed", "plugin:weather:feed"]
    assert "[mcp-events]" in answers[1]
    def idle(text, owner):
        for marker in [f"$.process.spawn ({owner})", f"$.tool.register ({owner})", f"$.command.register ({owner})"]:
            assert marker not in text, marker
    for owner in OWNERS:
        idle(text, owner)
    cli("plugin", "disable", "mcp-events@local-events")
    text, answers = session(root, env, "resumed", [(owner, "list_watches", {}) for owner in OWNERS], emit="ships")
    for owner, answer in zip(OWNERS, answers):
        assert "plugin:" + owner + ":feed" in answer and "active" in answer
    text, _ = session(root, env, "off", [], MCP_EVENTS_OFF="1")
    for owner in OWNERS:
        idle(text, owner)
    for owner in OWNERS:
        cli("plugin", "disable", owner + "@local-events")
    cli("plugin", "enable", "mcp-events@local-events")
    _, answers = session(root, env, "standalone", [("mcp-events", "list_event_types", {})])
    assert [s["server"] for s in json.loads(answers[0].split("\n", 1)[1])["servers"]] == ["personal"]
    print("Passed bundle isolation, delivery, full takeover, resume, off and standalone discovery.")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="events-claude-") as directory:
        check(Path(directory).resolve())
