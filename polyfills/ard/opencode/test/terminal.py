"""Answer the installed copy in OpenCode 2.4.1's standalone macOS terminal."""
import fcntl
import hashlib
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
import tempfile
import termios
import time

binary, work, package, owner = sys.argv[1:]
root = Path(work)
home, project = root / 'tui-home', root / 'tui-project'
home.mkdir()
project.mkdir()
(project / 'opencode.json').write_text(json.dumps({'plugins': [package]}))
candidates = [Path(os.environ['OPENTUI_LIB_PATH'])] if os.environ.get('OPENTUI_LIB_PATH') else []
for base in (Path(tempfile.gettempdir()), Path('/tmp')):
    candidates.extend(base.glob('.bun-*.dylib'))
library = next((p for p in candidates if p.is_file() and p.stat().st_size == 6896096
                and hashlib.sha256(p.read_bytes()).hexdigest() == '1bcfdce1830b672020ed454d0e3997a3ff109c39b9c85624529eeca70292bb8e'), None)
if not library:
    print('Terminal check skipped. The OpenCode 2.4.1 macOS arm64 OpenTUI library is unavailable.')
    sys.exit(0)

env = dict(PATH=os.environ['PATH'], HOME=str(home), TMPDIR=str(library.parent), TERM='xterm-256color',
           OPENTUI_LIB_PATH=str(library), OPENCODE_DISABLE_AUTOUPDATE='1', OPENCODE_DISABLE_MODELS_FETCH='1',
           OPENCODE_DISABLE_FFF='1', OPENCODE_DISABLE_FILEWATCHER='1', OPENCODE_DB=':memory:',
           BUN_RUNTIME_TRANSPILER_CACHE_PATH='0', npm_config_offline='true',
           HTTP_PROXY='http://127.0.0.1:1', HTTPS_PROXY='http://127.0.0.1:1', NO_PROXY='localhost,127.0.0.1')
master, slave = pty.openpty()
fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack('HHHH', 40, 120, 0, 0))
proc = subprocess.Popen([binary, '--standalone'], stdin=slave, stdout=slave, stderr=slave,
                        cwd=project, env=env, start_new_session=True)
os.close(slave)
choice = home / '.local/share/opencode/mcp-ard/bundled/choices' / hashlib.sha256(owner.encode()).hexdigest() / 'answer'

def wait_until(predicate, description):
    screen = b''
    deadline = time.monotonic() + 18
    while time.monotonic() < deadline:
        if select.select([master], [], [], .15)[0]:
            chunk = os.read(master, 16384)
            if b'\x1b[6n' in chunk:
                os.write(master, b'\x1b[1;1R')
            screen = (screen + chunk)[-50000:]
        text = re.sub(rb'\x1b\[[0-?]*[ -/]*[@-~]', b'', screen)
        if predicate(text):
            return
    raise AssertionError(description + ': ' + repr(text[-1200:]))

def dialog(text):
    return all(label in text for label in (owner.encode(), b'Turn on', b'Not now', b'registries'))

try:
    wait_until(dialog, 'startup question')
    os.write(master, b'\r')
    wait_until(lambda _: choice.exists() and choice.read_text() == 'off\n', 'default refusal')
    time.sleep(.5)
    os.write(master, b'\x10')
    time.sleep(.4)
    os.write(master, ('Change ARD for ' + owner).encode())
    time.sleep(.4)
    os.write(master, b'\r')
    wait_until(dialog, 'palette question')
    os.write(master, b'\x1b[B')
    time.sleep(.15)
    os.write(master, b'\r')
    wait_until(lambda _: choice.read_text() == 'on\n', 'saved approval')
    print('Standalone OpenCode asked despite ask:false, saved Not now, then saved Turn on from the ARD palette entry.')
finally:
    try:
        os.killpg(proc.pid, signal.SIGTERM)
        proc.wait(4)
    except subprocess.TimeoutExpired:
        os.killpg(proc.pid, signal.SIGKILL)
        proc.wait()
    except ProcessLookupError:
        pass
    os.close(master)
