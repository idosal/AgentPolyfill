"""Drive one setup command through a terminal and report its output and terminal mode."""
import fcntl
import json
import os
import pty
import re
import select
import struct
import subprocess
import sys
import termios
import time


def run(argv, steps):
    master, slave = pty.openpty()
    child = None
    try:
        fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack('HHHH', 48, 120, 0, 0))
        original = termios.tcgetattr(slave)
        child = subprocess.Popen(argv, stdin=slave, stdout=slave, stderr=slave)
        transcript = bytearray()
        offset = 0
        deadline = time.monotonic() + 20
        while time.monotonic() < deadline:
            if select.select([master], [], [], .05)[0]:
                transcript.extend(os.read(master, 65536))
                while steps:
                    prompt, keys = steps[0]
                    found = transcript.find(prompt.encode(), offset)
                    if found < 0:
                        break
                    if isinstance(keys, list):
                        menu = transcript[found:]
                        labels = re.findall(rb'\[ \] ([a-z-]+) \(', menu)
                        if not all(label.encode() in labels for label in keys):
                            break
                        cursor, strokes = 0, ''
                        for label in keys:
                            index = labels.index(label.encode())
                            strokes += ('j' if index >= cursor else 'k') * abs(index - cursor) + ' '
                            cursor = index
                        keys = strokes + '\r'
                    offset = found + len(prompt.encode())
                    os.write(master, keys.encode())
                    steps.pop(0)
            elif child.poll() is not None:
                if steps:
                    raise RuntimeError('Exited before ' + steps[0][0] + '\n' + transcript.decode())
                restored = termios.tcgetattr(slave) == original
                return dict(status=child.returncode, output=transcript.decode().replace('\r\n', '\n'),
                            restored=restored)
        raise TimeoutError('Waiting for ' + (steps[0][0] if steps else 'exit') + '\n' + transcript.decode())
    finally:
        if child and child.poll() is None:
            child.kill()
            child.wait()
        os.close(master)
        os.close(slave)


print(json.dumps(run(sys.argv[1:], json.load(sys.stdin))))
