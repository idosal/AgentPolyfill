"""Run a real terminal with no user prompt. Answer the named startup dialog only."""
from contextlib import contextmanager
import fcntl
import os
import pty
import re
import select
import signal
import struct
import termios
import time


@contextmanager
def terminal(argv, cwd):
    print('$', *argv, flush=True)
    pid, fd = pty.fork()
    if pid == 0:
        fcntl.ioctl(0, termios.TIOCSWINSZ, struct.pack('HHHH', 48, 160, 0, 0))
        os.chdir(cwd)
        os.execvp(argv[0], argv)
    try:
        yield fd
    finally:
        os.close(fd)
        os.kill(pid, signal.SIGTERM)
        for _ in range(50):
            if os.waitpid(pid, os.WNOHANG)[0]:
                break
            time.sleep(.05)
        else:
            os.kill(pid, signal.SIGKILL)
            os.waitpid(pid, 0)


def inspect_screen(fd, question, choices, snapshot, ready, timeout=35):
    screen = b''
    consent = False
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if select.select([fd], [], [], .15)[0]:
            part = os.read(fd, 65536)
            if not part:
                break
            for seq, response in [(b'\x1b[6n', b'\x1b[1;1R'), (b'\x1b[c', b'\x1b[?62;c')]:
                if seq in part:
                    os.write(fd, response)
            screen = (screen + re.sub(rb'\x1b\[[0-?]*[ -/]*[@-~]', b'', part))[-30000:]
            compact = re.sub(rb'\s+', b'', screen)
            if not consent and question in compact and all(choice in compact for choice in choices):
                time.sleep(.2)
                os.write(fd, b'\x1b[B')
                time.sleep(.15)
                os.write(fd, b'\r')
                consent = True
        result = snapshot()
        if ready(result):
            break
    return snapshot(), consent, screen.decode(errors='replace')
