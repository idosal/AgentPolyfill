"""Check a setup-generated plugin's consent and tool inventory in standalone OpenCode."""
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

binary, work, package, owner, mode, inventory, tool = sys.argv[1:]
home, project = Path(work, 'home'), Path(work, 'project')
home.mkdir()
project.mkdir()
(project / 'opencode.json').write_text(json.dumps({'plugins': [package]}))
choice = home / '.local/share/opencode/mcp-cards/bundled/choices' / hashlib.sha256(owner.encode()).hexdigest() / 'answer'
env = dict(PATH=os.environ['PATH'], HOME=str(home), TERM='xterm-256color', npm_config_offline='true',
           OPENCODE_DISABLE_AUTOUPDATE='1', OPENCODE_DISABLE_MODELS_FETCH='1', OPENCODE_DISABLE_FFF='1',
           OPENCODE_DISABLE_FILEWATCHER='1', OPENCODE_DB=':memory:', BUN_RUNTIME_TRANSPILER_CACHE_PATH='0',
           HTTP_PROXY='http://127.0.0.1:1', HTTPS_PROXY='http://127.0.0.1:1', NO_PROXY='localhost,127.0.0.1')

# OpenCode 2.4.1 can use its extracted macOS arm64 OpenTUI library.
candidates = [Path(os.environ['OPENTUI_LIB_PATH'])] if os.environ.get('OPENTUI_LIB_PATH') else []
for folder in (Path(tempfile.gettempdir()), Path('/tmp')):
    candidates.extend(folder.glob('.bun-*.dylib'))
for path in candidates:
    if path.is_file() and path.stat().st_size == 6896096 and hashlib.sha256(path.read_bytes()).hexdigest() == '1bcfdce1830b672020ed454d0e3997a3ff109c39b9c85624529eeca70292bb8e':
        env.update(OPENTUI_LIB_PATH=str(path), TMPDIR=str(path.parent))
        break

master, slave = pty.openpty()
fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack('HHHH', 40, 120, 0, 0))
proc = subprocess.Popen([binary, '--standalone'], stdin=slave, stdout=slave, stderr=slave,
                        cwd=project, env=env, start_new_session=True)
os.close(slave)

def question(text):
    return all(label in text for label in (b'Server Cards', owner.encode(), b'origins', b'Not now', b'Turn on'))

def wait_until(predicate, description, forbid_question=False):
    screen = b''
    deadline = time.monotonic() + 18
    while time.monotonic() < deadline:
        if select.select([master], [], [], .15)[0]:
            chunk = os.read(master, 16384)
            if not chunk:
                break
            if b'\x1b[6n' in chunk:
                os.write(master, b'\x1b[1;1R')
            screen = (screen + chunk)[-60000:]
        text = re.sub(rb'\x1b\[[0-?]*[ -/]*[@-~]', b'', screen)
        if forbid_question:
            assert not question(text), 'Unexpected startup question in the default installation'
        if predicate(text):
            return
    raise AssertionError(description + ': ' + repr(screen[-1500:]))

def snapshot():
    return json.loads(Path(inventory).read_text()) if Path(inventory).exists() else {}

def inventory_matches(expected, after=0):
    row = snapshot()
    return row.get('sample', 0) > after and [name for name in row['tools'] if name.startswith('cards_')] == expected

def saved():
    return choice.read_text().strip() if choice.exists() else None

command = ('Change Server Cards for ' + owner).encode()
try:
    if mode == 'ask':
        wait_until(question, 'startup question')
        wait_until(lambda _: inventory_matches([]), 'no Cards tool before consent')
        os.write(master, b'\r')
        wait_until(lambda _: saved() == 'off', 'Not now')
        sample = snapshot()['sample']
        wait_until(lambda _: inventory_matches([], sample), 'no Cards tool after Not now')
    else:
        wait_until(lambda text: b'ctrl+p' in text.lower() and inventory_matches([tool]),
                   'default terminal ready with discovery', forbid_question=True)
        assert saved() is None

    os.write(master, b'\x10')
    time.sleep(.4)
    os.write(master, command)
    wait_until(lambda text: command in text, 'palette command', forbid_question=mode == 'default')
    os.write(master, b'\r')
    wait_until(question, 'question opened from the palette')
    if mode == 'ask':
        os.write(master, b'\x1b[B')
        time.sleep(.15)
        os.write(master, b'\r')
        wait_until(lambda _: saved() == 'on' and inventory_matches([tool]), 'Turn on and discovery tool')
        print(f"OpenCode {snapshot()['version']}: Not now left zero Cards tools. Turn on in the palette exposed {tool}.")
    else:
        assert saved() is None
        print(f"OpenCode {snapshot()['version']}: {tool} was available with no startup question. The palette opened the question.")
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
