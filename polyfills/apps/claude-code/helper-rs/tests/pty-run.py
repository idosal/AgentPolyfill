# Runs a command in a pseudo-terminal and answers its questions, for the tests that
# need a real terminal. Standard library only; run with `python3 -I`.
#   python3 -I pty-run.py "answer 1|answer 2|…" -- command args…
# Each answer is typed (with Enter) when the command shows its next "[y/N/?]"
# question; what the command printed is written to standard output. A command
# still running after 30 seconds is killed, with its process group, and this
# exits with 124: a prompt that hangs fails the test instead of holding it.
import os
import pty
import select
import signal
import sys
import time

answers = sys.argv[1].split("|")
command = sys.argv[3:]
pid, fd = pty.fork()
if pid == 0:
    os.execvp(command[0], command)
out = b""
sent = 0
deadline = time.time() + 30
status = None
while status is None and time.time() < deadline:
    ready, _, _ = select.select([fd], [], [], 0.2)
    if ready:
        try:
            data = os.read(fd, 4096)
        except OSError:
            data = b""
        if data:
            out += data
            if out.count(b"[y/N/?]") > sent and sent < len(answers):
                os.write(fd, (answers[sent] + "\n").encode())
                sent += 1
            continue
    # Nothing to read, or the terminal closed: has the command ended?
    try:
        ended, code = os.waitpid(pid, os.WNOHANG)
    except ChildProcessError:
        ended, code = pid, 0
    if ended:
        status = os.waitstatus_to_exitcode(code)
    elif ready:
        time.sleep(0.05)
if status is None:
    # pty.fork made the command the leader of a session of its own: its group goes with it.
    try:
        os.killpg(pid, signal.SIGKILL)
    except OSError:
        pass
    try:
        os.waitpid(pid, 0)
    except ChildProcessError:
        pass
    status = 124
sys.stdout.buffer.write(out)
sys.stdout.buffer.flush()
sys.exit(status if status >= 0 else 1)
