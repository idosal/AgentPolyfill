"""Observe server and terminal modules in a private OpenCode terminal."""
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
import termios
import time
import tempfile

binary, root, project = sys.argv[1:]
home = Path(root, 'terminal-home')
home.mkdir()
libraries = [Path(os.environ['OPENTUI_LIB_PATH'])] if 'OPENTUI_LIB_PATH' in os.environ else []
for folder in [Path(tempfile.gettempdir()), Path('/tmp')]:
    libraries.extend(folder.glob('.bun-*.dylib'))
def matches(path):
    if path.stat().st_size != 6896096:
        return False
    with path.open('rb') as f:
        digest = hashlib.sha256()
        for chunk in iter(lambda: f.read(65536), b''):
            digest.update(chunk)
    return digest.hexdigest() == '1bcfdce1830b672020ed454d0e3997a3ff109c39b9c85624529eeca70292bb8e'

lib = next((path for path in libraries if path.is_file() and matches(path)), None)
if lib is None:
    print('Terminal check skipped. The installed OpenTUI library for OpenCode 2.4.1 on macOS arm64 is unavailable.')
    sys.exit(0)
env = dict(PATH=os.environ['PATH'], HOME=str(home), TMPDIR=str(lib.parent), TERM='xterm-256color',
           OPENTUI_LIB_PATH=str(lib), npm_config_offline='true', EVENTS_TEST_TERMINAL='1',
           OPENCODE_DISABLE_AUTOUPDATE='1', OPENCODE_DISABLE_MODELS_FETCH='1',
           OPENCODE_DISABLE_FFF='1', OPENCODE_DISABLE_FILEWATCHER='1', OPENCODE_DB=':memory:',
           BUN_RUNTIME_TRANSPILER_CACHE_PATH='0')
master, slave = pty.openpty()
fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack('HHHH', 40, 120, 0, 0))
proc = subprocess.Popen([binary, '--standalone'], stdin=slave, stdout=slave, stderr=slave,
                        cwd=project, env=env, start_new_session=True)
os.close(slave)
try:
    end = time.monotonic() + 30
    screen = b''
    answered = False
    text = b''
    tools = Path(root,'tools')
    catalog = lambda name: 'events_'+hashlib.sha256(name.encode()).hexdigest()[:20]+'_list_event_types'
    def saved(owner):
        file = home / '.local/share/opencode/mcp-events/choices' / hashlib.sha256(owner.encode()).hexdigest() / 'answer'
        return file.read_text().strip() if file.is_file() else None

    # Alpha asks at startup. Beta has never asked, and shares Alpha's tools.
    changes = [('alpha', 'off', 'on'), ('beta', None, 'off'), ('beta', 'off', 'on')]
    current = 0
    key = 0
    next_key = 0
    while time.monotonic() < end:
        if select.select([master], [], [], .2)[0]:
            screen = (screen + os.read(master, 16384))[-30000:]
            text = re.sub(rb'\x1b\[[0-?]*[ -/]*[@-~]', b'', screen)
            if not answered and b'Turn on' in text and b'Not now' in text and b'alpha' in text and b'notify OpenCode' in text and b'palette.' in text:
                os.write(master,b'\r')
                answered = True
                screen = b''
            if b'\x1b[6n' in screen:
                os.write(master,b'\x1b[1;1R')
                screen=screen.replace(b'\x1b[6n',b'')
        owner, before, after = changes[current]
        if key == 0 and answered and saved(owner) == before:
            key = 1
            next_key = time.monotonic() + 1
        if key in (1, 2, 3) and time.monotonic() >= next_key:
            os.write(master, (b'\x10', ('Change Events for ' + owner).encode(), b'\r')[key-1])
            key += 1
            next_key = time.monotonic() + .5
            screen = text = b''
        if key == 4 and b'Turn on' in text and b'Not now' in text and owner.encode() in text:
            if after == 'on':
                os.write(master, b'\x1b[B')
                time.sleep(.15)
            os.write(master, b'\r')
            key = 5
        if key == 5 and saved(owner) == after:
            current += 1
            if current == len(changes):
                break
            key = 0
    for name in ('terminals', 'servers'):
        path = Path(root, name)
        if not path.exists():
            raise AssertionError('OpenCode did not load ' + name + ': ' + repr(screen[-500:]))
        rows = [json.loads(row) for row in path.read_text().splitlines()]
        assert len({row[0] for row in rows}) == 1 and len(rows) >= 2, rows
        if name == 'terminals':
            assert len({row[1] for row in rows}) == 1, rows
        print('Standalone terminal, '+name+' share PID '+str(rows[0][0]),flush=True)
    assert current == len(changes), f'Palette change {current} failed: ' + repr(text[-1800:])
    observed = [json.loads(row) for row in tools.read_text().splitlines()]
    assert [catalog('beta')] in observed and observed[-1] == [catalog('alpha')], observed
    print('The palette reversed the startup refusal for alpha and turned automatic Events off and on for beta.', flush=True)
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
