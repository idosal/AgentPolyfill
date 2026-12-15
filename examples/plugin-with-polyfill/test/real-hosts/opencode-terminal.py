"""Inspect OpenCode's live command palette with all terminal wrappers loaded."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import sys
from terminal import inspect_screen, terminal

binary, root, owner, output, phase, package, *extra = sys.argv[1:]
project = Path(root, 'standalone')
project.mkdir(exist_ok=phase != 'bundled')
(project / 'opencode.json').write_text(json.dumps({'plugins': [package, *extra]}))
# The installed standalone macOS build accepts its already-extracted OpenTUI runtime.
for library in Path('/tmp').glob('.bun-*.dylib'):
    if library.stat().st_size == 6896096 and hashlib.sha256(library.read_bytes()).hexdigest() == '1bcfdce1830b672020ed454d0e3997a3ff109c39b9c85624529eeca70292bb8e':
        target = Path(os.environ['TMPDIR'], library.name)
        if not target.exists():
            shutil.copyfile(library, target)
        os.environ['OPENTUI_LIB_PATH'] = str(target)
        break
os.environ.update(TERM='xterm-256color', OPENCODE_DISABLE_AUTOUPDATE='1', OPENCODE_DISABLE_MODELS_FETCH='1', OPENCODE_DB=':memory:',
                  OPENCODE_DISABLE_FILEWATCHER='1', OPENCODE_DISABLE_FFF='1', BUNDLE_COMMAND_INVENTORY=output)
report = Path(output)
ids = json.loads(os.environ['BUNDLE_EXPECT_COMMANDS'])

def snapshot():
    return json.loads(report.read_text()) if report.exists() else []


with terminal([binary, '--standalone'], project) as fd:
    commands, consent, screen = inspect_screen(fd, ('TurnonARDfor' + owner).encode(), [b'Notnow', b'Turnon'], snapshot,
        lambda rows: all(any(c.get('id') == name for c in rows) for name in ids))
report.write_text(json.dumps(dict(commands=commands, screen=screen[-800:])))
