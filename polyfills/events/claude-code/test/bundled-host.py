"""Exercise installed Events plugins in an isolated Claude Code terminal session."""
import fcntl
import hashlib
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
import time

ADAPTER = Path(__file__).resolve().parents[1]
OWNERS = ("weather", "ships")
KEY = "sk-ant-local-placeholder-for-events-only"
PROBE = r"""
export const register = (on) => {
  let delivery
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    $.ui.log('ATTENDANCE ' + e.isInteractive, {to: 'debug'})
    $.clock.after(1200, async () => {
      try {
        $.ui.log('SESSION-READY', {to: 'debug'})
        const gate = await $.env.get('CHECK_GATE')
        if (gate) while (!(await $.fs.exists(gate))) await $.clock.sleep(50)
        if (gate && await $.env.get('CHECK_ENABLE') === '1') {
          const tools = ['list_event_types', 'watch_event', 'unwatch_event', 'list_watches', 'get_event', 'recent_events']
          while (true) {
            const names = (await $.tool.list()).map(tool => tool.name)
            if (tools.every(tool => names.includes('mcp__weather__' + tool))) break
            await $.clock.sleep(100)
          }
        }
        // A catalog update refreshes the owner's tool server.
        async function callTool(owner, tool, args) {
          for (let attempt = 0; ; attempt++) {
            try {
              const listed = await $.tool.list()
              if (!listed.some(t => t.name === 'mcp__' + owner + '__' + tool)) throw new Error('no connected MCP tool')
              return await $.mcp.call(owner, tool, args)
            } catch (err) {
              if (attempt >= 30 || !String(err).includes('no connected MCP tool')) throw err
              await $.clock.sleep(100)
            }
          }
        }
        if (await $.env.get('CHECK_DISABLED') === '1') {
          const remaining = (await $.tool.list()).filter(t => t.name.startsWith('mcp__weather__'))
          if (remaining.length) throw new Error('Weather still exposes tools after refusal')
        }
        for (const [owner, tool, args] of JSON.parse(await $.env.get('CHECK_CALLS'))) {
          const result = tool === 'help'
            ? { content: [{ text: (await $.command.run({ command: owner + '-events', args: 'help' })).text }] }
            : await callTool(owner, tool, args)
          $.ui.log('CHECK ' + JSON.stringify({owner, tool, args, result}), {to: 'debug'})
        }
        if (await $.env.get('CHECK_CLEAR')) {
          const before = await $.session.id()
          $.ui.log('CLEAR-READY', {to: 'debug'})
          while (before === await $.session.id()) await $.clock.sleep(50)
          const listing = await callTool('ships', 'list_watches', {})
          $.ui.log('ROTATED ' + JSON.stringify([before, await $.session.id()]), {to:'debug'})
          if (!listing.content[0].text.includes('plugin:weather:feed')) throw new Error('Publisher watch missing after clear')
        }
        $.ui.log('COMPLETE', {to: 'debug'})
        const owner = await $.env.get('CHECK_EMITTER')
        if (owner) {
          while (!delivery) await $.clock.sleep(100)
          const serving = await $.env.get('CHECK_SERVING') || owner
          const call = async (tool, args) => (await callTool(serving, tool, { ...args, ...(serving !== owner && {plugin: owner}) })).content[0].text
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
    if (e.origin?.kind === 'plugin' && e.origin.name === (await $.env.get('CHECK_SERVING') || await $.env.get('CHECK_EMITTER'))) delivery = e.text
    return next(e)
  })
}
"""


def put(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value))


def session(root, env, label, calls, emit=None, choice=None, reopen=False, was_on=False, switch=None, **settings):
    log = root / (label + ".log")
    argv = ["claude", "--plugin-dir", str(root / "observer"), "--debug-file", str(log)]
    gate = root / (label + ".answered")
    pid, fd = pty.fork()
    if pid == 0:
        fcntl.ioctl(0, termios.TIOCSWINSZ, struct.pack("HHHH", 44, 140, 0, 0))
        os.chdir(root / "project")
        os.execvpe("claude", argv, dict(env, CHECK_DISABLED="1" if was_on else "0", CHECK_ENABLE="1" if choice == "Turn on" else "0", CHECK_GATE=str(gate) if choice or switch else "", CHECK_CALLS=json.dumps(calls), CHECK_EMITTER=emit or "", **settings))
    sent = False
    command_sent = False
    chosen = False
    cleared = False
    exited = False
    screen = b""
    try:
        deadline = time.monotonic() + 25
        while time.monotonic() < deadline:
            if select.select([fd], [], [], .15)[0]:
                data = os.read(fd, 65536)
                screen = (screen + data)[-65536:]
                if b"\x1b[6n" in data:
                    os.write(fd, b"\x1b[1;1R")
                if b"\x1b[c" in data:
                    os.write(fd, b"\x1b[?62;c")
            text = log.read_text() if log.exists() else ""
            visible = re.sub(rb"\x1b\[[0-?]*[ -/]*[@-~]", b"", screen)
            compact = re.sub(rb"\s+", b"", visible)
            if switch and "): SESSION-READY" in text:
                if not command_sent:
                    os.write(fd, ("/ships-events " + switch).encode())
                    time.sleep(.15)
                    os.write(fd, b"\r")
                    command_sent = True
                if ("Eventsare" + switch + "forships.").encode() in compact:
                    gate.touch(exist_ok=True)
            if choice and "): SESSION-READY" in text:
                if reopen and not command_sent:
                    assert ("$.tool.register (weather)" in text) == was_on
                    os.write(fd, b"/weather-events preference")
                    time.sleep(.15)
                    os.write(fd, b"\r")
                    command_sent = True
                if not chosen and b"1.Notnow" in compact and b"2.Turnon" in compact:
                    assert b"TurnonEventsforweather" in compact
                    assert compact.index(b"1.Notnow") < compact.index(b"2.Turnon")
                    if not was_on:
                        assert "$.process.spawn (weather)" not in text and "$.tool.register (weather)" not in text
                    if choice == "Turn on":
                        os.write(fd, b"\x1b[B")
                        time.sleep(.15)
                    os.write(fd, b"\r" if choice != "dismiss" else b"\x1b")
                    chosen = True
                if chosen and (("$.tool.register (weather)" in text) if choice == "Turn on" else (b"Eventsareoff" in compact or "weather: Events are off" in text)):
                    gate.touch(exist_ok=True)
            if not cleared and "): CLEAR-READY" in text:
                os.write(fd, b"/clear")
                time.sleep(.15)
                os.write(fd, b"\r")
                cleared = True
            if "): CHECK-ERROR" in text:
                raise AssertionError(label + ' ' + text.split("): CHECK-ERROR")[-1][:400] + '\n' + '\n'.join(l[-320:] for l in text.splitlines() if 'tool.register' in l or 'hook skipped' in l or '$.ui.log' in l)[-2400:])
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
            raise AssertionError(label + " timed out: " + visible.decode(errors="replace")[-1300:] + "\n" + "\n".join(line[-300:] for line in text.splitlines() if "CHECK " in line or "hook skipped" in line or "did not load" in line or "Events preference:" in line)[-2400:])
        results = [json.loads(line.split("): CHECK ", 1)[1]) for line in text.splitlines() if "): CHECK " in line]
        assert len(results) == len(calls)
        if not choice:
            assert b"TurnonEventsforweather" not in compact
        if emit:
            delivery = next(json.loads(line.split("): DELIVERY ", 1)[1]) for line in text.splitlines() if "): DELIVERY " in line)
            owner, wake, recent, record, stopped = delivery
            assert owner == emit and wake.startswith("[" + owner + "]") and recent.startswith("[" + owner + "]")
            assert record["server"] == "plugin:" + owner + ":feed" and record["data"]["ticketId"] == owner
            if owner == "ships":
                assert stopped.startswith("[ships] Stopped " + record["watch"] + " ")
        if cleared:
            before, after = next(json.loads(l.split("): ROTATED ", 1)[1]) for l in text.splitlines() if "): ROTATED " in l)
            claims = root / "config/plugins/events-claims"
            prefix = lambda sid: hashlib.sha256(sid.encode()).hexdigest()
            assert not list(claims.glob(prefix(before) + ".*"))
            assert len(list(claims.glob(prefix(after) + ".*.claim.json"))) == 2
            os.kill(pid, signal.SIGTERM)
            for _ in range(80):
                if os.waitpid(pid, os.WNOHANG)[0]:
                    exited = True
                    break
                if select.select([fd], [], [], .05)[0]:
                    try:
                        os.read(fd, 65536)
                    except OSError:
                        pass
            assert exited and not list(claims.glob(prefix(after) + ".*")), (exited, [f.read_text() for f in claims.glob(prefix(after) + ".*")], "\n".join(l[-340:] for l in log.read_text().splitlines()[-200:] if "end" in l or "claims" in l or "hook skipped" in l or "exit" in l)[-2800:])
        return text, [r["result"]["content"][0]["text"] for r in results]
    finally:
        log.unlink(missing_ok=True)
        os.close(fd)
        if not exited:
            os.kill(pid, signal.SIGTERM)
        for _ in range(30):
            if exited or os.waitpid(pid, os.WNOHANG)[0]:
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
    real_claude = shutil.which("claude")
    native = Path(real_claude).resolve()
    if native.parent.name == "versions":
        installed = root / "home/.local/share/claude/versions" / native.name
        installed.parent.mkdir(parents=True)
        installed.symlink_to(native)
        executable = root / "home/.local/bin/claude"
        executable.parent.mkdir(parents=True)
        executable.symlink_to(installed)
    env.update(MCP_EVENTS_RUNTIME=shutil.which("node"), USE_BUILTIN_RIPGREP="0",
               BUN_RUNTIME_TRANSPILER_CACHE_PATH="0", TMPDIR=str(root / "temp"))
    (root / "temp").mkdir()
    wrapper = root / "bin/claude"
    wrapper.parent.mkdir()
    wrapper.write_text("""#!/usr/bin/env python3
import json, os, subprocess, sys
argv = [os.environ['REAL_CLAUDE'], *sys.argv[1:]]
if sys.argv[1:] == ['plugin','list','--json'] and os.environ.get('CHECK_NO_LIST') and os.environ.get('CLAUDE_PLUGIN_ROOT','').endswith(('/weather','/ships')):
    sys.exit(1)
if sys.argv[1:] == ['plugin','list','--json'] and os.environ.get('CHECK_OMIT') and os.environ.get('CLAUDE_PLUGIN_ROOT','').endswith('/ships'):
    rows = json.loads(subprocess.check_output(argv))
    print(json.dumps([r for r in rows if not r['id'].startswith('weather@')]))
else:
    os.execv(argv[0], argv)
""")
    wrapper.chmod(0o700)
    env.update(REAL_CLAUDE=real_claude, PATH=str(wrapper.parent) + os.pathsep + env["PATH"])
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
        for file in json.loads((ADAPTER / "bundle-manifest.json").read_text())["files"]:
            destination = bundle / file["to"]
            destination.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy(ADAPTER / file["from"], destination)
        if owner == "weather":
            put(bundle / "bundle.json", {"ask": True})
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
    third = market / "harbor"
    shutil.copytree(market / "ships", third)
    manifest = json.loads((third / ".claude-plugin/plugin.json").read_text())
    manifest.update(name="harbor", mcpServers={"feed": fixture("harbor", "${CLAUDE_PLUGIN_ROOT}/fixture.ts")})
    put(third / ".claude-plugin/plugin.json", manifest)
    metadata = third / "integrations/deep/events/dist/package.json"
    shutil.copytree(ADAPTER / "mod", market / "mcp-events", ignore=shutil.ignore_patterns("node_modules", ".test-state", ".wrangler", "types", "tsconfig.json"))
    put(market / ".claude-plugin/marketplace.json", dict(name="local-events", owner={"name": "local-events"}, plugins=[dict(name=p, source="./" + p) for p in (*OWNERS, "harbor", "mcp-events")]))
    put(root / "observer/.claude-plugin/plugin.json", dict(name="observer", version="1.0.0"))
    put(root / "observer/hooks/hooks.json", {"modules": ["./register.ts"]})
    (root / "observer/hooks/register.ts").write_text(PROBE)
    cli("--version")
    cli("plugin", "test", str(market / "mcp-events"))
    cli("plugin", "marketplace", "add", str(market))
    for owner in OWNERS:
        cli("plugin", "install", owner + "@local-events")
    unattended = root / "unattended.log"
    subprocess.run(["claude", "--plugin-dir", str(root / "observer"), "--debug-file", str(unattended),
                    "-p", "/help"], cwd=project, env=env, timeout=30, capture_output=True)
    trace = unattended.read_text()
    assert "): ATTENDANCE false" in trace, "Claude Code did not start an unattended session"
    assert "$.tool.register (weather)" not in trace and "$.process.spawn (weather)" not in trace
    assert "$.command.register (weather)" not in trace
    unattended.unlink()
    ambient = root / "ambient.json"
    put(ambient, {"mcpServers": {"personal": fixture("personal", ADAPTER / "test/fixture-events-server.ts")}})
    calls = []
    for owner in OWNERS:
        calls.extend([(owner, "list_event_types", {}), (owner, "watch_event", {"server": "personal", "event": "ticket.created"}),
                      (owner, "watch_event", {"server": "plugin:" + owner + ":feed", "event": "ticket.created"}), (owner, "help", {})])
    text, _ = session(root, env, "declined", [], choice="Not now")
    assert "$.tool.register (weather)" not in text and "$.process.spawn (weather)" not in text
    text, _ = session(root, env, "remembered-no", [])
    assert "$.ui.ask (weather)" not in text and "$.tool.register (weather)" not in text and "$.process.spawn (weather)" not in text
    weather = market / "weather"
    example = weather / "vendor/monitor"
    loaded = weather / ".events"
    example.rename(loaded)
    shutil.copytree(loaded, example, ignore=shutil.ignore_patterns("bundle.json"))
    put(weather / "hooks/hooks.json", {"modules": ["../.events/hooks/bundled.ts"]})
    _, answers = session(root, env, "ambiguous", [("ships", "list_event_types", {})])
    assert [s["server"] for s in json.loads(answers[0].split("\n", 1)[1])["servers"]] == ["plugin:ships:feed"]
    shutil.rmtree(example)
    loaded.rename(example)
    put(weather / "hooks/hooks.json", {"modules": ["../vendor/monitor/hooks/bundled.ts"]})
    text, answers = session(root, env, "bundled", calls, emit="weather", choice="Turn on", reopen=True, MCP_EVENTS_CONFIG=str(ambient), MCP_EVENTS_STATE=str(root / "shared"))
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
        assert f"$.ui.ask ({owner})" not in text
    hidden, _ = session(root, env, "full-without-list", [], CHECK_NO_LIST="1")
    for owner in OWNERS:
        idle(hidden, owner)
    cli("plugin", "disable", "mcp-events@local-events")
    text, answers = session(root, env, "combined", [("ships", "list_event_types", {}), ("ships", "list_watches", {})],
                            emit="weather", CHECK_SERVING="ships")
    assert "$.tool.register (weather)" not in text and "$.process.spawn (weather)" not in text
    assert "$.command.register (weather)" in text
    members = json.loads(answers[0].split("\n", 1)[1])["servers"]
    assert sorted((m["plugin"], m["server"]) for m in members) == [(p, "plugin:" + p + ":feed") for p in sorted(OWNERS)]
    watches = json.loads(answers[1])
    assert sorted((w["plugin"], w["status"]) for w in watches) == [(p, "active") for p in sorted(OWNERS)]
    assert all((config / "plugins/data" / (p + "-local-events") / "mcp-events" / p / "sessions").is_dir() for p in OWNERS)
    text, answers = session(root, env, "partial", [(p, "list_event_types", {}) for p in OWNERS], emit="ships", CHECK_OMIT="1")
    for p, answer in zip(OWNERS, answers):
        assert "\n" in answer, (p, answer)
        assert [r["server"] for r in json.loads(answer.split("\n", 1)[1])["servers"]] == ["plugin:" + p + ":feed"]
    session(root, env, "clear", [("ships", "list_watches", {})], CHECK_CLEAR="1")
    listing = [("ships", "list_event_types", {})]
    _, served = session(root, env, "serving-copy-off", listing, switch="off")
    assert [row["plugin"] for row in json.loads(served[0].split("\n", 1)[1])["servers"]] == ["weather"]
    session(root, env, "serving-copy-on", listing, switch="on")
    settings_file = market / "weather/vendor/monitor/bundle.json"
    put(settings_file, {"ask": True, "combine": False})
    _, separate = session(root, env, "private", [(p, "list_event_types", {}) for p in OWNERS])
    for owner, answer in zip(OWNERS, separate):
        assert [s["server"] for s in json.loads(answer.split("\n", 1)[1])["servers"]] == ["plugin:" + owner + ":feed"]
    put(settings_file, {"ask": True})
    cli("plugin", "install", "harbor@local-events")
    for label, winner in [("same-three", "harbor"), ("mixed-three", "ships")]:
        if label == "mixed-three":
            pkg = json.loads(metadata.read_text())
            pkg["version"] = "0.10.0-rc.1"
            put(metadata, pkg)
        text, answers = session(root, env, label, [(winner, "list_event_types", {})])
        assert {s["server"] for s in json.loads(answers[0].split("\n", 1)[1])["servers"]} == {"plugin:" + p + ":feed" for p in (*OWNERS, "harbor")}
        for owner in [p for p in (*OWNERS, "harbor") if p != winner]:
            assert "$.tool.register (" + owner + ")" not in text and "$.process.spawn (" + owner + ")" not in text
    # A default-mode follower keeps its command even when harbor owns its helper.
    pkg = json.loads(metadata.read_text())
    pkg["version"] = json.loads((ADAPTER / "bundle-manifest.json").read_text())["version"]
    put(metadata, pkg)
    listing = [("harbor", "list_event_types", {})]
    for label, switch in [("follower-off", "off"), ("saved-follower-off", None)]:
        _, answers = session(root, env, label, listing, switch=switch)
        assert {s["plugin"] for s in json.loads(answers[0].split("\n", 1)[1])["servers"]} == {"harbor", "weather"}
    _, restored = session(root, env, "follower-on", [("ships", "list_event_types", {})], switch="on")
    assert [s["plugin"] for s in json.loads(restored[0].split("\n", 1)[1])["servers"]] == ["ships"]
    cli("plugin", "disable", "harbor@local-events")
    cli("plugin", "disable", "ships@local-events")
    _, answers = session(root, env, "leader-removed", [("weather", "list_watches", {})], emit="weather")
    assert json.loads(answers[0])[0]["server"] == "plugin:weather:feed"
    cli("plugin", "enable", "ships@local-events")
    _, withdrawn = session(root, env, "withdraw", [("ships", "list_event_types", {})], choice="dismiss", reopen=True)
    assert [r["server"] for r in json.loads(withdrawn[0].split("\n", 1)[1])["servers"]] == ["plugin:ships:feed"]
    text, _ = session(root, env, "remembered-dismissal", [])
    assert "$.tool.register (weather)" not in text and "$.process.spawn (weather)" not in text
    text, _ = session(root, env, "off", [], MCP_EVENTS_OFF="1")
    for owner in OWNERS:
        idle(text, owner)
    for owner in OWNERS:
        cli("plugin", "disable", owner + "@local-events")
    cli("plugin", "enable", "mcp-events@local-events")
    _, answers = session(root, env, "standalone", [("mcp-events", "list_event_types", {})])
    assert [s["server"] for s in json.loads(answers[0].split("\n", 1)[1])["servers"]] == ["personal"]
    print("Passed unattended startup, native consent, remembered refusal, ambiguous copies, preference reversal, same-session activation, two and three publishers, mixed versions, private copies, partial inventory, session rotation and exit cleanup, exclusive tools, publisher delivery, leader removal, default-mode follower off/on, full takeover, off and standalone discovery.")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="events-claude-") as directory:
        check(Path(directory).resolve())
