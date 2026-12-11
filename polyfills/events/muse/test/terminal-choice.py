"""Exercise terminal opt-in with the installed native Muse executable and its echo provider."""
from host_environment import muse_test_path
import fcntl
import json
import os
from pathlib import Path
import pty
import re
import select
import shutil
import struct
import subprocess
import tempfile
import termios
import time

adapter = Path(__file__).resolve().parents[1]
def check(ask, scratch):
    home = Path(scratch)
    env = {
        "HOME": scratch, "TMPDIR": scratch, "PATH": os.environ["PATH"], "TERM": "xterm-256color",
        "XDG_CONFIG_HOME": str(home / ".config"), "XDG_DATA_HOME": str(home / ".local/share"),
    }
    env["PATH"] = muse_test_path(home, env)
    workspace = home / "workspace"
    workspace.mkdir()
    root = home / "owner"
    folder = "embedded"
    copy = root / folder
    copy.mkdir(parents=True)
    manifest = json.loads((adapter / "bundle-manifest.json").read_text())
    for item in manifest["files"]:
        shutil.copyfile(adapter / item["from"], copy / item["to"])
    if ask:
        (copy / "bundle.json").write_text('{"ask":true}')
    plugin = {"schemaVersion": 1, "name": "garden", "description": "Local publisher", "version": "1.0.0",
              "compat": {"source": "native", "manifestDir": ".muse-plugin"}, "capabilities": {}}
    for op in manifest["entry"]["json"]:
        dest = plugin
        for key in op["path"][:-1]:
            dest = dest.setdefault(key, {})
        values = json.dumps(op["append"]).replace("{folder}", folder).replace("{owner}", "garden")
        dest.setdefault(op["path"][-1], []).extend(json.loads(values))
    (root / ".muse-plugin").mkdir()
    (root / ".muse-plugin/plugin.json").write_text(json.dumps(plugin))
    for op in [("install", str(root)), ("approve", "garden")]:
        subprocess.run(["muse", "plugins", *op, "--json"], env=env, cwd=workspace, stdout=subprocess.DEVNULL, check=True, timeout=10)
    shutil.rmtree(root)
    decision = home / ".local/share/muse/plugins/data/garden/mcp-events/bundle-choice"

    def terminal(prompt, expected, *messages):
        master, slave = pty.openpty()
        fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", 30, 80, 0, 0))
        child = subprocess.Popen(["muse", "--provider", "echo", "--trust-workspace", "--disable-shell", prompt],
                                 cwd=workspace, env=env, stdin=slave, stdout=slave, stderr=slave)
        os.close(slave)
        transcript = bytearray()
        visible = b""
        try:
            end = time.monotonic() + 13
            while time.monotonic() < end:
                if select.select([master], [], [], .15)[0]:
                    try:
                        buf = os.read(master, 8192)
                    except OSError:
                        break
                    if not buf:
                        break
                    transcript.extend(buf)
                    if b"\x1b[6n" in buf:
                        os.write(master, b"\x1b[1;1R")
                visible = re.sub(rb"\x1b\[[0-?]*[ -/]*[@-~]", b"", transcript)
                wrapped = b' '.join(visible.split())
                saved = decision.read_text() if decision.is_file() else None
                if saved == expected and all(m.encode() in wrapped for m in messages):
                    print(f"Muse terminal for {prompt!r}, saved={saved!r}: " + " | ".join(messages))
                    return
            shown = re.sub(rb"[^\x20-\x7e]+", b" ", visible)
            raise RuntimeError(f"{prompt}: decision={decision.read_text() if decision.exists() else None}, "
                               + shown.decode()[-1400:])
        finally:
            os.close(master)
            if child.poll() is None:
                child.terminate()
                try:
                    child.wait(3)
                except subprocess.TimeoutExpired:
                    child.kill()
                    child.wait()

    if not ask:
        terminal("Hello", None, "echo: Hello")
        terminal("turn off events for garden", "off", "Prompt blocked by hook", "turn on events for garden")
        terminal("turn on events for garden", "on", "Prompt blocked by hook", "turn off events for garden")
        print("PASS: Muse handled off and on for a plugin that started without a question.")
        return
    terminal("Hello", "off", "Turn on Events for garden?", "Type events help", "echo: Hello")
    terminal("events help", "off", "Prompt blocked by hook", "notify Muse Code", "not now for garden",
             "turn on events for garden", "turn off events for garden")
    terminal("Not now for garden.", "off", "Prompt blocked by hook", "turn on events for garden")
    terminal("Turn on Events for GARDEN.", "on", "Prompt blocked by hook", "turn off events for garden")
    terminal("turn off events for garden", "off", "Prompt blocked by hook", "turn on events for garden")
    print("PASS: Muse displayed the notice and full help, handled all three answers locally, and echoed the ordinary prompt.")

for ask in (True, False):
    with tempfile.TemporaryDirectory(prefix="muse-events-terminal-") as scratch:
        check(ask, scratch)
