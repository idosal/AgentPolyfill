"""Read Claude's tool inventory and answer the publisher's ARD startup dialog."""
import json
from pathlib import Path
import re
import sys
from terminal import terminal, inspect_screen

binary, directory, owner, phase, desired, *options = sys.argv[1:]
expected = json.loads(desired)
root = Path(directory)
log = root / (phase + '.log')

visibility = []
result = ''

def snapshot():
    global visibility, result
    trace = log.read_text(errors='replace') if log.exists() else ''
    snapshots = re.findall(r'\): BUNDLE_INVENTORY (\[.*\])', trace)
    flags = re.findall(r'\): BUNDLE_VISIBILITY (\[.*\])', trace)
    visibility = json.loads(flags[-1]) if flags else []
    results = re.findall(r'\): BUNDLE_RESULT (.+)', trace)
    result = results[-1] if results else ''
    return json.loads(snapshots[-1]) if snapshots else []


def ready(tools):
    if '--clock' in options:
        return bool(result)
    return set(expected).issubset(tools) and ('--auto' not in options or bool(result))


with terminal([binary, '--plugin-dir', str(root / 'observer'), '--debug-file', str(log)], root / 'project') as fd:
    tools, consent, screen = inspect_screen(fd, ('TurnonARDfor' + owner + '?').encode(), [b'1.Notnow', b'2.Turnon'], snapshot, ready, timeout=100 if '--clock' in options else 35)
trace = log.read_text(errors='replace') if log.exists() else ''
errors = [line for line in trace.splitlines() if (owner in line or 'register-polyfills' in line) and re.search(r'hook skipped|did not load|failed to load|\[ERROR\]|duplicate command', line, re.I)]
errors.extend(sorted(set(line.split('HooksError: ')[-1] for line in trace.splitlines() if owner in line and 'HooksError: ' in line)))
commands = re.findall(r'\$\.command\.register \(' + re.escape(owner) + r'\): (\S+)', trace)
registrations = re.findall(r'\$\.tool\.register \(' + re.escape(owner) + r'\): (mcp__\S+) visible after \d+ms', trace)
(root / 'claude-inventory.json').write_text(json.dumps(dict(tools=tools, visibility=visibility, registrations=registrations, commands=commands, errors=errors, consent=consent, result=result, screen=screen[-600:])))
