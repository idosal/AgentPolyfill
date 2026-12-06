"""Exercise a signed-in Claude Code session with the official channel and a fictional Budget request."""
import json
import os
import shutil
import sqlite3
import subprocess
import time
from uuid import uuid4


def run_claude(root, channel, database, capture, caption):
    work = database.parent.parent
    project = work / "claude-code-project"
    project.mkdir(mode=0o700)
    config = project / "mcp.json"
    config.write_text(json.dumps({"mcpServers": {"imsg": {
        "command": shutil.which("node"), "args": [str(root / "claude-channel.mjs"), str(channel)]
    }}}))
    debug = work / "claude-code-debug.log"
    command = ["claude", "--strict-mcp-config", "--mcp-config", str(config),
               "--dangerously-load-development-channels", "server:imsg",
               "--tools", "", "--allowedTools", "mcp__imsg__app_get-budget-data,mcp__imsg__reply",
               "--permission-mode", "default", "--disable-slash-commands", "--no-chrome",
               "--setting-sources", "project", "--debug-file", str(debug), "--model", "sonnet"]
    # Claude owns its terminal and any consent dialogs. Its debug log stays in the private test directory.
    try:
        terminal = os.open(os.ttyname(0), os.O_RDWR)
    except OSError as error:
        raise RuntimeError("Run --claude-code from a terminal to confirm the local development channel.") from error
    try:
        claude = subprocess.Popen(command, cwd=project, stdin=terminal, stdout=terminal, stderr=terminal)
    finally:
        os.close(terminal)
    try:
        sent = False
        deadline = time.monotonic() + 150
        while claude.poll() is None and time.monotonic() < deadline:
            log = debug.read_text(errors="replace") if debug.exists() else ""
            if 'MCP server "imsg": Channel notifications skipped' in log:
                raise RuntimeError("Claude connected but declined channel notifications. Check this session's Channels availability.")
            if not sent and 'MCP server "imsg": Channel notifications registered' in log and "watching chat.db" in log:
                prompt = "Show my budget. Please use Budget Allocator and send this exact final reply in this chat: " + caption
                with sqlite3.connect(database) as connection:
                    row = connection.execute("INSERT INTO message VALUES(?,?,NULL,?,0,0,'iMessage',1,NULL)",
                                             (str(uuid4()), prompt, int((time.time() - 978307200) * 1e9)))
                    connection.execute("INSERT INTO chat_message_join VALUES(1,?)", (row.lastrowid,))
                sent = True
            if sent and capture.exists() and capture.stat().st_size:
                print("PASS signed-in Claude Code received the official channel notification and submitted its reply.", flush=True)
                return
            time.sleep(.25)
        raise RuntimeError("Claude did not submit the fictional reply within the test window.")
    finally:
        if claude.poll() is None:
            claude.terminate()
            try:
                claude.wait(timeout=6)
            except subprocess.TimeoutExpired:
                claude.kill()
                claude.wait()
