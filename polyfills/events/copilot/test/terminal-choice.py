"""Choose Turn on in an isolated Copilot terminal."""
from datetime import datetime, timezone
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

def terminate(_signal, _frame):
    raise SystemExit(1)


signal.signal(signal.SIGTERM, terminate)
pid, fd = pty.fork()
if not pid:
    os.execvp(sys.argv[1], sys.argv[1:])
fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", 38, 130, 0, 0))
output = b""
chosen = False
trusted = False
watch_sent = False
confirmed = False
reversal_shown = False
emitted = False
passed = False
home = Path(os.environ["COPILOT_HOME"])
log = Path(os.environ["FAKE_MODEL_LOG"])
offset = log.stat().st_size
deadline = time.monotonic() + 45
try:
    while time.monotonic() < deadline:
        if select.select([fd], [], [], 0.1)[0]:
            try:
                output = (output + os.read(fd, 32768))[-160000:]
            except OSError:
                break
        text = re.sub(rb"\x1b\[[0-?]*[ -/]*[@-~]", b"", output)
        if b"Events for alpha is on." in text and b"choice.mjs" in text:
            reversal_shown = True
        if b"Do you trust the files in this folder?" in text and not trusted:
            os.write(fd, b"\r")
            trusted = True
        if b"Not now" in text and b"Turn on" in text and b"alpha" in text and not chosen:
            os.write(fd, b"\x1b[B")
            time.sleep(0.15)
            os.write(fd, b"\r")
            chosen = True
        choices = home / "events-choices"
        if chosen and not watch_sent and choices.exists() and any(f.read_text() == "on" for f in choices.iterdir()):
            elected = False
            for path in home.glob("events-claims/session-*/claims.json"):
                rows = json.loads(path.read_text())
                if len(rows) == 2 and all(r["holder"] == "alpha" for r in rows):
                    try:
                        os.kill(rows[0]["pid"], 0)
                        elected = True
                    except ProcessLookupError:
                        pass
            if not elected:
                continue
            os.write(fd, b'CALL alpha_events_watch_event {"server":"beta-server","event":"ticket.created","note":"show the ticket"}')
            time.sleep(0.2)
            os.write(fd, b"\r")
            watch_sent = True
        if watch_sent and not confirmed and b"Watch it" in text and b"Don" in text:
            os.write(fd, b"\x1b[B")
            time.sleep(0.15)
            os.write(fd, b"\r")
            confirmed = True
        if confirmed and not emitted and any(home.glob("bundled-events/*/threads/*/watches.json")):
            time.sleep(0.4)
            with (Path.cwd() / "beta/upstream.jsonl").open("a") as file:
                file.write(json.dumps({"eventId": "real-1", "name": "ticket.created", "timestamp": datetime.now(timezone.utc).isoformat(),
                                       "data": {"ticketId": "T-555"}}) + "\n")
            emitted = True
        if emitted:
            with log.open("rb") as file:
                file.seek(offset)
                trace = file.read()
            records = [json.loads(line) for line in trace.splitlines() if line.endswith(b"}")]
            messages = [m for r in records for m in r.get("msgs", [])]
            wake = any(m["role"] == "user" and "Read event IDs with alpha_events_get_event" in str(m.get("content")) for m in messages)
            fetched = any(m["role"] == "tool" and "T-555" in str(m.get("content")) for m in messages)
            if wake and fetched:
                if not reversal_shown:
                    raise RuntimeError("Copilot did not show the Events confirmation and reversal command.")
                for owner, answer in [("alpha", "off"), ("alpha", "on"), ("beta", "off")]:
                    script = Path.cwd() / owner / "nested/arbitrary copy/choice.mjs"
                    result = subprocess.run([sys.argv[1], str(script), answer], capture_output=True, text=True, timeout=15)
                    if result.returncode or f"Events for {owner} is {answer}." not in result.stdout:
                        raise RuntimeError("The running mount could not change its answer: " + result.stderr)
                passed = True
                print("PASS native consent, visible reversal command, watch confirmation, idle wake, event retrieval and directory-mount settings.")
                break
        time.sleep(0.05)
    else:
        raise RuntimeError(f"Terminal steps {chosen, watch_sent, confirmed, emitted}: " + text[-2000:].decode(errors="replace")
                           + "\nModel: " + log.read_text()[-1700:])
    if not passed:
        raise RuntimeError("Terminal closed before the event was retrieved.")
finally:
    try:
        os.killpg(pid, signal.SIGKILL)
    except ProcessLookupError:
        pass
    os.close(fd)
    os.waitpid(pid, 0)
