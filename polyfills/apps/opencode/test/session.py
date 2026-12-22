"""Exercise the form in a stock OpenCode 2.5 terminal attached to serve-world.ts.

Usage: session.py NODE OPENCODE [--off]. The terminal draws only the cells that
change, so the screen is rebuilt from the output before each check.
"""
import codecs
import fcntl
import json
import os
from pathlib import Path
import pty
import re
import select
import signal
import struct
import subprocess
import sys
import termios
import time
import unicodedata

here = Path(__file__).resolve().parent
node, opencode = sys.argv[1], sys.argv[2]
off = "--off" in sys.argv[3:]
ROWS, COLS = 40, 150


class Screen:
    """Enough of a VT100 for OpenTUI's output: cursor moves, erases and text."""

    def __init__(self):
        self.grid = [[" "] * COLS for _ in range(ROWS)]
        self.row = self.col = 0
        self.decoder = codecs.getincrementaldecoder("utf-8")("replace")
        self.pending = ""

    def text(self):
        return "\n".join("".join(line).rstrip() for line in self.grid)

    def put(self, char):
        wide = unicodedata.east_asian_width(char) in "WF"
        if self.col + (2 if wide else 1) > COLS:
            self.col, self.row = 0, min(self.row + 1, ROWS - 1)
        self.grid[self.row][self.col] = char
        if wide and self.col + 1 < COLS:
            self.grid[self.row][self.col + 1] = ""
        self.col += 2 if wide else 1

    def csi(self, params, final):
        values = [int(p) if p.isdigit() else 0 for p in params.lstrip("?<>=").split(";")] if params else []
        first = values[0] if values else 0
        if final in "Hf":
            self.row = min(max((values[0] if values and values[0] else 1) - 1, 0), ROWS - 1)
            self.col = min(max((values[1] if len(values) > 1 and values[1] else 1) - 1, 0), COLS - 1)
        elif final == "G":
            self.col = min(max((first or 1) - 1, 0), COLS - 1)
        elif final == "d":
            self.row = min(max((first or 1) - 1, 0), ROWS - 1)
        elif final in "ABCD":
            step = first or 1
            if final == "A": self.row = max(self.row - step, 0)
            if final == "B": self.row = min(self.row + step, ROWS - 1)
            if final == "C": self.col = min(self.col + step, COLS - 1)
            if final == "D": self.col = max(self.col - step, 0)
        elif final == "J" and first == 2:
            self.grid = [[" "] * COLS for _ in range(ROWS)]
        elif final == "K":
            start, end = {0: (self.col, COLS), 1: (0, self.col + 1), 2: (0, COLS)}.get(first, (self.col, COLS))
            for c in range(start, end):
                self.grid[self.row][c] = " "

    def feed(self, data):
        s = self.pending + self.decoder.decode(data)
        self.pending = ""
        i = 0
        while i < len(s):
            ch = s[i]
            if ch == "\x1b":
                if i + 1 >= len(s):
                    self.pending = s[i:]
                    return
                kind = s[i + 1]
                if kind == "[":
                    j = i + 2
                    while j < len(s) and not ("\x40" <= s[j] <= "\x7e"):
                        j += 1
                    if j >= len(s):
                        self.pending = s[i:]
                        return
                    self.csi(s[i + 2:j], s[j])
                    i = j + 1
                    continue
                if kind in "]P_^X":
                    bel, st = s.find("\x07", i + 2), s.find("\x1b\\", i + 2)
                    ends = [e for e in (bel if kind == "]" else -1, st) if e >= 0]
                    if not ends:
                        self.pending = s[i:]
                        return
                    end = min(ends)
                    i = end + (1 if end == bel else 2)
                    continue
                i += 3 if kind in "()#" else 2
                continue
            if ch == "\r":
                self.col = 0
            elif ch == "\n":
                self.row = min(self.row + 1, ROWS - 1)
            elif ch == "\b":
                self.col = max(self.col - 1, 0)
            elif ch >= " " and ch != "\x7f":
                self.put(ch)
            i += 1


world = subprocess.Popen([node, str(here / "serve-world.ts"), "off" if off else "on"],
                         stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
info = json.loads(world.stdout.readline())
screen = Screen()
master, slave = pty.openpty()
fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", ROWS, COLS, 0, 0))


def terminal():
    os.setsid()
    fcntl.ioctl(0, termios.TIOCSCTTY, 0)


env = dict(info["env"], TERM="xterm-256color", COLORTERM="truecolor")
for name in ("MCP_APPS_CLI_CHROME", "MCP_APPS_CLI_CELL_ENGINE"):
    if os.environ.get(name):
        env[name] = os.environ[name]
proc = subprocess.Popen([opencode, "--server", info["url"], "--session", info["sessionID"], info["project"]],
                        cwd=info["project"], env=env, stdin=slave, stdout=slave, stderr=slave, preexec_fn=terminal)
os.close(slave)


def pump(seconds):
    end = time.monotonic() + seconds
    while time.monotonic() < end and proc.poll() is None:
        if not select.select([master], [], [], .05)[0]:
            continue
        try:
            data = os.read(master, 65536)
        except OSError:
            return
        if b"\x1b[6n" in data:
            os.write(master, b"\x1b[%d;%dR" % (screen.row + 1, screen.col + 1))
        if b"\x1b[c" in data:
            os.write(master, b"\x1b[?1;2c")
        screen.feed(data)


def see(*texts, seconds=30):
    end = time.monotonic() + seconds
    while time.monotonic() < end and proc.poll() is None:
        pump(.2)
        if all(text in screen.text() for text in texts):
            print("OpenCode showed " + " · ".join(texts), flush=True)
            return
    raise AssertionError("OpenCode did not show " + repr(texts) + "\n" + screen.text())


def key(value, settle=.3):
    os.write(master, value)
    pump(settle)


def find(text):
    """Where text is on the screen, as 1-based column and row."""
    for row, line in enumerate(screen.text().split("\n")):
        col = line.find(text)
        if col >= 0:
            return col + 1, row + 1
    raise AssertionError("OpenCode did not show " + repr(text) + "\n" + screen.text())


def mouse(button, col, row, settle=.3):
    """A press and release (or one wheel step) in the terminal's SGR mouse encoding."""
    key(b"\x1b[<%d;%d;%dM" % (button, col, row), .05)
    if button < 64:
        key(b"\x1b[<%d;%d;%dm" % (button, col, row), settle)
    else:
        pump(settle)


def resize(cols):
    fcntl.ioctl(master, termios.TIOCSWINSZ, struct.pack("HHHH", ROWS, cols, 0, 0))
    proc.send_signal(signal.SIGWINCH)
    pump(2)


def app_width():
    return int(re.search(r"WIDTH (\d+) PX", screen.text()).group(1))


def type_text(text):
    for char in text:
        key(char.encode(), .03)


def board():
    lines = (Path(info["project"]) / "board.log").read_text().splitlines()
    return [json.loads(line) for line in lines]


def run_command():
    """Run /mcp-app once OpenCode has loaded the plugin and offers the command."""
    end = time.monotonic() + 40
    while time.monotonic() < end:
        type_text("/mcp-app")
        pump(1)
        if "Show an app a tool returned in this session" in screen.text():
            key(b"\r", 1)
            return
        key(b"\x7f" * len("/mcp-app"), 1)
    raise AssertionError("OpenCode did not offer /mcp-app\n" + screen.text())


try:
    see("ctrl+p commands")
    run_command()
    see("Turn on MCP Apps in OpenCode" if off else "No tool in this session has returned an app yet.")
    key(b"\r", 1)
    world.stdin.write("show\n")
    world.stdin.flush()
    see("TOOL RESULT")
    if off:
        run_command()
        see("Turn on MCP Apps in OpenCode", '"mcp_apps": true')
        assert "A tool returned an app" not in screen.text()
        sys.exit(0)
    see("A tool returned an app. Run /mcp-app to open it.")
    run_command()
    see("Open MCP App?", 'Open the app "board" returned for "show_board"?', "External destinations: none.")
    # The person can resize the terminal while they review the app: it opens at the panel's new size.
    resize(COLS - 20)
    key(b"\r")
    see(" PX")
    pump(2)
    narrow = app_width()
    resize(COLS)
    assert narrow < app_width(), "the app opened %d pixels wide in a narrower panel" % narrow
    # The panel takes input once it says so; the app's first frame comes a moment before.
    # OpenCode reports the mouse by default, so the app is told it can hover.
    see("COUNT 0", 'input {"label":"terminal"}', "HOVER yes", "Bump", "Click, scroll or type in the app")
    # The panel can fill the screen but not float, and OpenCode has no place for model context.
    see("MODES inline,fullscreen NO CONTEXT")
    col, row = find("Bump")
    mouse(0, col + 1, row, 1)
    see("Call this MCP tool?", '"tool": "bump"')
    key(b"\r")
    see("COUNT 1")
    col, row = find("COUNT 1")
    mouse(65, col + 1, row, 1)
    see("WHEEL DOWN")
    key(b"\t")
    key(b"\r", 1)
    see("Call this MCP tool?", '"tool": "reset"')
    key(b"\r")
    see("DECLINED")
    key(b"\x17", 1)
    see("The app closed. Run /mcp-app to open it again.")
    wire = board()
    opened = next(i for i, m in enumerate(wire) if m.get("params", {}).get("name") == "show_board")
    assert {m["pid"] for m in wire[opened:]} == {wire[opened]["pid"]}, "the app used the model's connection: " + json.dumps(wire)
    assert [m["params"]["name"] for m in wire if m["method"] == "tools/call"] == ["show_board", "bump"]
    print("Session checks passed", flush=True)
finally:
    try:
        proc.send_signal(signal.SIGTERM)
        proc.wait(5)
    except Exception:
        proc.kill()
    world.stdin.close()
    world.wait(30)
