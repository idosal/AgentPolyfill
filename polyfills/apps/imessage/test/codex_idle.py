"""Two real Codex terminal clients on an isolated app server, driven through pseudo terminals."""
import fcntl
import json
import os
import pty
import signal
import shutil
import sqlite3
import struct
import subprocess
import termios
import threading
import time
from contextlib import ExitStack
from pathlib import Path


def run_idle(binary, env, project, remote, ready, inject, done, log, *, server_env=None, overrides=(), owner_prompt=None):
    processes = []
    def wait(predicate, message, timeout=45):
        end = time.monotonic() + timeout
        while time.monotonic() < end:
            if predicate():
                return
            if any(p.poll() is not None for p in processes):
                break
            time.sleep(.2)
        raise RuntimeError(message)
    def stop(proc):
        if proc.poll() is None:
            os.killpg(proc.pid, signal.SIGTERM)
            try:
                proc.wait(5)
            except subprocess.TimeoutExpired:
                os.killpg(proc.pid, signal.SIGKILL)
                proc.wait()
    def read_term(fd, path):
        with path.open("wb") as output:
            dismissed = False
            try:
                while data := os.read(fd, 8192):
                    output.write(data)
                    output.flush()
                    if not dismissed and b"Use existing model" in data:
                        dismissed = True
                        time.sleep(.35)
                        os.write(fd,b"\x1b[B")
                        time.sleep(.15)
                        os.write(fd,b"\r")
                    if b"\x1b[6n" in data:
                        os.write(fd, b"\x1b[1;1R")
            except OSError:
                pass
    profile = Path(env["CODEX_HOME"])
    def threads():
        result = {}
        if server_env is None:
            paths = (profile/"sessions").rglob("rollout-*.jsonl")
        else:
            # Use only the two sessions in this fresh project. Leave other signed-in
            # conversations (and their transcripts) out of the receiver test.
            paths = []
            for db in Path(server_env["CODEX_SQLITE_HOME"]).glob("state_*.sqlite"):
                with sqlite3.connect(db.as_uri() + "?mode=ro", uri=True) as conn:
                    if conn.execute("SELECT 1 FROM sqlite_master WHERE name='threads'").fetchone():
                        paths.extend(Path(row[0]) for row in conn.execute("SELECT rollout_path FROM threads WHERE cwd=?", (str(project),)) if row[0])
        for p in paths:
            if not p.is_file(): continue
            rows = []
            for line in p.read_text().splitlines():
                try: rows.append(json.loads(line))
                except ValueError: pass
            if rows:
                events = [r["payload"] for r in rows if r["type"] == "event_msg" or (r["type"] == "response_item" and r["payload"].get("role") == "user")]
                result[rows[0]["payload"]["id"]] = events
        return result
    def turn_counts():
        return {k:sum(x["type"] in ("task_complete","turn_complete") for x in events) for k,events in threads().items()}
    with ExitStack() as stack:
        srv = subprocess.Popen([binary,"app-server",*overrides,"--listen",remote],cwd=project,env=server_env or env,stdout=log,stderr=log,start_new_session=True)
        stack.callback(stop,srv)
        processes.append(srv)
        wait(lambda: Path(remote.removeprefix("unix://")).exists(), "isolated app server unavailable", 150 if server_env else 45)
        for key,prompt in [("spectator","Unpaired observer session. Respond only with Ready, then stop. Do not call tools."),("owner",owner_prompt or "Pair this iMessage thread and watch it.")]:
            fd, slave = pty.openpty()
            fcntl.ioctl(slave,termios.TIOCSWINSZ,struct.pack("HHHH",36,120,0,0))
            def controlling_terminal():
                os.setsid()
                fcntl.ioctl(0, termios.TIOCSCTTY, 0)
            proc = subprocess.Popen([binary,"--remote",remote,"--no-alt-screen",prompt],cwd=project,env={**env,"TERM":"xterm-256color"},
                                    stdin=slave,stdout=slave,stderr=slave,preexec_fn=controlling_terminal)
            os.close(slave)
            stack.callback(os.close,fd)
            stack.callback(stop,proc)
            processes.append(proc)
            threading.Thread(target=read_term,args=(fd,profile/(key+".tty")),daemon=True).start()
            wait(lambda: len([n for n in turn_counts().values() if n==1]) == len(processes)-1,
                 key+" Codex terminal did not finish its initial turn",120 if server_env else 75)
        assert ready(), "watch was not registered"
        before=turn_counts()
        assert len(before)==2 and sorted(before.values()) == [1,1]
        inject()
        wait(lambda: done() and sorted(turn_counts().values()) == [1,2],
             "incoming message did not wake the paired terminal",120 if server_env else 65)
        receipt = []
        for thread, events in threads().items():
            messages=[part.get("text","") for e in events if e.get("role") == "user" for part in e["content"]]
            observer=any("Unpaired observer session." in m for m in messages)
            assert sum(m.startswith("[mcp-events]") for m in messages) == (0 if observer else 1)
            receipt.append({"role":"spectator" if observer else "owner","threadId":thread,
                            "turnsBefore":before[thread],"turnsAfter":turn_counts()[thread],
                            "eventTurns":sum(m.startswith("[mcp-events]") for m in messages)})
        assert {row["role"] for row in receipt} == {"owner","spectator"}
        (profile / "wake-proof.json").write_text(json.dumps(receipt))
        print("PASS two existing idle Codex terminal threads; only the paired thread ran a second turn.",flush=True)

    # Both isolated terminal clients and the test app server have exited.
    shutil.rmtree(profile / ".tmp", ignore_errors=True)
