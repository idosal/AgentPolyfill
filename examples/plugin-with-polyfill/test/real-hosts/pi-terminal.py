"""Pi offers its Apps viewer in the terminal UI. Read every family's tools there."""
import json
import os
from pathlib import Path
import re
import select
import sys
import time
from terminal import terminal

node, binary, observer, report, phase, owner, *options = sys.argv[1:]
file = Path(report)
file.unlink(missing_ok=True)


def snapshot():
    return json.loads(file.read_text()) if file.exists() else dict(tools=[], commands=[], servers=[])


def ready(data):
    prefixes = ['apps', 'events', 'skills', 'files']
    if '--auto' not in options:
        prefixes.extend(['cards', 'ard'])
    elif 'mcp__feed__preview' not in data['tools']:
        return False
    return all(any(n.startswith(p + '_' + owner + '_') for n in data['tools']) for p in prefixes) and (
        ('start_task' if phase == 'takeover' else 'tasks_' + owner + '_start_task') in data['tools'])


with terminal([node, binary, '--offline', '--no-session', '-e', observer], Path(report).parent) as fd:
    # Pi redraws only changed rows. Confirm a choice only after its selection marker appears.
    trust = b'Do not trust (this session only)'
    ard = b'Turn on'
    target = None
    declined = consent = False
    history = frame = b''
    deadline = time.monotonic() + 35
    while time.monotonic() < deadline and not ready(snapshot()):
        if not select.select([fd], [], [], .15)[0]:
            continue
        part = os.read(fd, 65536)
        if not part:
            break
        for query, response in [(b'\x1b[6n', b'\x1b[1;1R'), (b'\x1b[c', b'\x1b[?62;c')]:
            if query in part:
                os.write(fd, response)
        history = (history + part)[-60000:]
        frame = (frame + part)[-60000:]
        visible = re.sub(rb'\x1b\][^\x07]*?(?:\x07|\x1b\\)|\x1b\[[0-?]*[ -/]*[@-~]', b'', frame)
        compact = re.sub(rb'\s+', b'', visible)
        if target is None:
            if not declined and b'Trustprojectfolder?' in compact and trust in visible:
                target = trust
            elif not consent and b'ARDfor' + owner.encode() in compact and b'Notnow' in compact and b'Turnon' in compact:
                target = ard
        if target is None:
            continue
        marked = re.findall('→'.encode() + rb' *([^\r\n]+)', visible)
        if not marked:
            continue
        if marked[-1].strip() == target:
            os.write(fd, b'\r')
            if target == trust:
                declined = True
                print('Pi selected Do not trust (this session only).', flush=True)
            else:
                consent = True
            target = None
        else:
            os.write(fd, b'\x1b[B')
        frame = b''
    data = snapshot()
    screen = re.sub(rb'\x1b\[[0-?]*[ -/]*[@-~]', b'', history).decode(errors='replace')
errors = [line.strip()[-400:] for line in screen.splitlines() if re.search(r'MCP Apps disabled|extension (error|failed)|duplicate (tool|command)|tool name conflict', line, re.I)]
file.write_text(json.dumps(dict(**data, consent=consent, screen=screen[-800:], errors=errors)))
