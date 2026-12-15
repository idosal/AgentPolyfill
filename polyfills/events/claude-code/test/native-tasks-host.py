"""Offline Claude terminal regression. A test hook plays the model's part.
Only the local fixture is callable. No account, model or native Events beta is required.
"""
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
sys.path.insert(0, str(ROOT / "examples/plugin-with-polyfill/test/real-hosts"))
from terminal import terminal, inspect_screen

# Read a real fixture event through the shared client. Check the empty feed first.
FEED = """
import { EventsConnection } from CLIENT
import { appendFileSync, writeFileSync } from 'node:fs'
const file = process.argv[2]
writeFileSync(file, '')
const conn = new EventsConnection('feed', {
    command: process.execPath, args: ['--no-warnings', SERVER], env: { FIXTURE_UPSTREAM: file }
})
try {
    await conn.connect(3000)
    await conn.list()
    const poll = cursor => conn.poll({ name: 'ticket.created', arguments: {}, cursor })
    const first = await poll(null)
    if (first.events.length || !first.cursor) throw Error('expected an empty feed')
    const ticket = { eventId: 'event-42', name: 'ticket.created', timestamp: new Date().toISOString(), data: { id: 'ticket-42' } }
    appendFileSync(file, JSON.stringify(ticket) + '\\n')
    const { events } = await poll(first.cursor)
    if (events.length === 1 && events[0].eventId === ticket.eventId) console.log(events[0].data.id)
} finally { await conn.close() }
"""

PROBE = """
export const register = on => {
    on('prompt.submit', {}, async ($, e, next) => {
        if (e.origin.kind === 'task-notification') $.ui.log('TASK-RESULT ' + JSON.stringify(e.text), { to: 'debug' })
        return next(e)
    })
    on('session.start', {}, async ($, e, next) => {
        const started = await next(e)
        const check = async () => {
            try {
                const tool = 'mcp__jobs__slow'
                if (!(await $.tool.list()).some(t => t.name === tool)) return $.clock.after(250, check)
                const feed = await $.process.run(COMMAND, { timeoutMs: 5000 })
                if (feed.exitCode !== 0 || feed.stdout.trim() !== 'ticket-42') throw Error('fixture event missing ' + feed.stderr)
                await $.tool.call({ tool, text: 'ticket-42' })
            } catch (error) { $.ui.log('TASK-ERROR ' + String(error), { to: 'debug' }) }
        }
        $.clock.after(350, check)
        return started
    })
}
"""


def exercise(root, claude, node):
    project, config, probe = root / "project", root / ".claude", root / "observer"
    debug, wire = root / "debug", root / "wire"
    for directory in (project, config, probe / ".claude-plugin", probe / "hooks", root / "tmp"):
        directory.mkdir(parents=True)

    def write(path, value):
        path.write_text(json.dumps(value))

    key = "sk-ant-offline-test-placeholder"
    write(config / ".claude.json", dict(hasCompletedOnboarding=True, theme="dark",
          customApiKeyResponses=dict(approved=[key[-20:]], rejected=[]),
          projects={str(project): dict(hasTrustDialogAccepted=True, hasCompletedProjectOnboarding=True)}))
    write(config / "settings.json", {"permissions": {"allow": ["mcp__jobs__slow"]}})
    write(root / "mcp.json", {"mcpServers": {"jobs": {
        "command": node, "args": [str(ROOT / "polyfills/tasks/codex/test/fixture-tasks-server.mjs")],
        "env": {"FIXTURE_LOG": str(wire), "FIXTURE_TASK_MS": "1400", "FIXTURE_POLL_MS": "400"}
    }}})
    write(probe / ".claude-plugin/plugin.json", {"name": "observer", "version": "1.0.0"})
    write(probe / "hooks/hooks.json", {"modules": ["./probe.ts"]})
    feed = root / "feed.mjs"
    feed.write_text(FEED.replace("CLIENT", json.dumps((HERE.parent / "src/events-client.ts").as_uri()))
                    .replace("SERVER", json.dumps(str(HERE / "fixture-events-server.ts"))))
    command = [node, "--no-warnings", str(feed), str(root / "tickets.jsonl")]
    (probe / "hooks/probe.ts").write_text(PROBE.replace("COMMAND", json.dumps(command)))

    argv = [claude, "--strict-mcp-config", "--mcp-config", str(root / "mcp.json"),
            "--plugin-dir", str(probe), "--debug-file", str(debug)]
    offline = "http://127.0.0.1:1"
    env = dict(PATH=os.environ["PATH"], HOME=str(root), SHELL="/bin/sh", TERM="xterm-256color",
               TMPDIR=str(root / "tmp"), CLAUDE_CODE_TMPDIR=str(root / "tmp"), CLAUDE_CONFIG_DIR=str(config),
               ANTHROPIC_BASE_URL=offline, ANTHROPIC_API_KEY=key, HTTP_PROXY=offline, HTTPS_PROXY=offline,
               CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC="1", CLAUDE_CODE_DISABLE_OFFICIAL_MARKETPLACE_AUTOINSTALL="1",
               DISABLE_TELEMETRY="1", DISABLE_AUTOUPDATER="1", API_RETRY_MAX="0", CLAUDE_CODE_EXPERIMENTAL_CODE_MODE="0")

    def snapshot():
        return debug.read_text(errors="replace") if debug.exists() else ""

    def ready(log):
        return "TASK-RESULT " in log or "TASK-ERROR " in log

    with patch.dict(os.environ, env, clear=True), terminal(argv, project) as fd:
        log, _, _ = inspect_screen(fd, b"never-answer-a-dialog", [], snapshot, ready, timeout=20)
    markers = [line for line in log.splitlines() if ready(line)]
    assert len(markers) == 1 and "<status>completed</status>" in markers[0] and "done: ticket-42" in markers[0], markers
    requests = [json.loads(line) for line in wire.read_text().splitlines()]
    calls = [r["params"] for r in requests if r["method"] == "tools/call"]
    assert len(calls) == 1 and calls[0]["name"] == "slow"
    assert "io.modelcontextprotocol/tasks" in calls[0]["_meta"]["io.modelcontextprotocol/clientCapabilities"]["extensions"]
    assert any(r["method"] == "tasks/get" for r in requests)
    print("PASS  Claude Code completed the task from the fixture event and notified its session.")


if __name__ == "__main__":
    binary = shutil.which(os.environ.get("CLAUDE_BIN", "claude"))
    node = shutil.which("node")
    if not binary or not node:
        sys.exit("Set CLAUDE_BIN to the Claude Code executable and put Node 22.18+ on PATH.")
    with tempfile.TemporaryDirectory() as tmp:
        exercise(Path(tmp).resolve(), binary, node)
