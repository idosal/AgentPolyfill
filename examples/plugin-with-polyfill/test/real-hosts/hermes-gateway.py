"""Read the installed Hermes gateway's tool and slash command inventories."""
import json
import os
from pathlib import Path
import re
import shlex
import shutil
import subprocess
import sys

binary, package, report, phase = sys.argv[1:]
repo = Path(__file__).resolve().parents[4]
sys.path[:0] = [str(repo / 'polyfills/events/hermes/test'), str(repo / 'tools/hermes')]
from bundled_gateway import bind_runtime, runtime, runtime_env
from gateway import clean_env
from harness import World

source, key, venv, _ = runtime()
full = phase == 'takeover'
owner = Path(package).name
world = World({'ard-discovery': repo / 'polyfills/ard/hermes/plugin'} if full else {},
              inventory_root=Path(report).parent / 'hermes-profile')
errors = []
try:
    empty = world.dir / 'empty-skills'
    if phase == 'bundled':
        bind_runtime(world.hermes_home, key, venv)
        empty.mkdir()
    shim = world.dir / 'gateway'
    shim.write_text('#!/bin/sh\nshift\nexec ' + shlex.quote(binary) + ' --run-module "$@"\n')
    shim.chmod(0o700)
    os.environ.update(HERMES_SRC=str(source), HERMES_PYTHON=str(shim))
    plugin = world.hermes_home / 'plugins' / owner
    if phase == 'bundled':
        shutil.copytree(package, plugin)
    world.write_config({**world.config, 'plugins': {'enabled': [owner] + (['ard-discovery'] if full else []),
                        'entries': {owner + '/runtime': {'allow_gateway_injection': True}}}})
    env = runtime_env(source, empty)
    if phase == 'bundled':
        for part in ['runtime', 'mcp']:
            args = [binary, 'plugins', 'validate', str(plugin / part), '--json']
            print('$', shlex.join(args), flush=True)
            check = subprocess.run(args, env=clean_env(world.dir, env), cwd=world.dir, capture_output=True, text=True, timeout=30)
            try:
                result = json.loads(check.stdout)
                if not result['ok'] or check.returncode:
                    errors.append('validation: ' + part + ' ' + json.dumps([v for v in result['checks'] if not v['ok']]))
            except (ValueError, KeyError):
                errors.append('validation: ' + part + ' ' + (check.stderr + check.stdout)[-1500:])
    print('$', shlex.join([binary, '--run-module', 'tui_gateway.entry']), flush=True)
    gateway = world.start(env)
    sid = world.session()
    answer = None
    if phase == 'bundled':
        def choose(method, params):
            question, = params['questions']
            if method != 'clarify' or question['choices'] != ['Not now', 'Turn on'] or 'ARD' not in question['question']:
                raise ValueError(str(params))
            return {'answers': {'q0': 'Turn on'}}
        gateway.answer = choose
        answer = gateway.request('slash.exec', {'session_id': sid, 'command': owner + '-ard'})['output']
    names = [t['name'] for s in gateway.request('tools.show', {'session_id': sid})['sections'] for t in s['tools']]
    commands = list(gateway.request('commands.catalog', {'session_id': sid})['plugin_commands'])
    if world.requests():
        errors.append('Hermes recorded a model request')
    for line in (world.dir / 'gateway-stderr.log').read_text().splitlines():
        if owner in line and re.search(r'error|failed|duplicate|could not load|\[mcp:feed\]', line, re.I):
            errors.append(line)
    Path(report).write_text(json.dumps(dict(tools=names, commands=commands, answer=answer, errors=errors)))
finally:
    world.close()
