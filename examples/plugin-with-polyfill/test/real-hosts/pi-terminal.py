"""Pi offers its Apps viewer in the terminal UI. Read every family's tools there."""
import json
from pathlib import Path
import re
import sys
from terminal import inspect_screen, terminal

node, binary, observer, report, phase, owner = sys.argv[1:]
file = Path(report)
file.unlink(missing_ok=True)


def snapshot():
    return json.loads(file.read_text()) if file.exists() else dict(tools=[], commands=[], servers=[])


def ready(data):
    return all(any(n.startswith(p + '_' + owner + '_') for n in data['tools']) for p in ['apps', 'events', 'skills', 'cards', 'ard', 'files']) and (
        ('start_task' if phase == 'takeover' else 'tasks_' + owner + '_start_task') in data['tools'])


with terminal([node, binary, '--offline', '--no-session', '-e', observer], Path(report).parent) as fd:
    data, consent, screen = inspect_screen(fd, b'ARDfor' + owner.encode(), [b'Notnow', b'Turnon'], snapshot, ready)
errors = [line.strip()[-400:] for line in screen.splitlines() if re.search(r'MCP Apps disabled|extension (error|failed)|duplicate (tool|command)|tool name conflict', line, re.I)]
file.write_text(json.dumps(dict(**data, consent=consent, screen=screen[-800:], errors=errors)))
