"""Read the installed Hermes gateway's tool and slash command inventories."""
import json
import os
from pathlib import Path
import re
import shlex
import shutil
import subprocess
import sys

binary, package, report, phase, *options = sys.argv[1:]
auto = '--auto' in options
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
        if auto:
            # Install may synchronize the package manager. Clone its runtime and
            # selected environment, never the user's settings, plugins or keys.
            origin = source.parent / 'installs' / key
            state = world.hermes_home / 'installs' / key
            facts = json.loads((origin / 'facts.json').read_text())
            selected = facts['packages']['venv']
            for item in ['environment', 'resolved_lock']:
                selected[item] = str(state / Path(selected[item]).relative_to(origin))
            shutil.copytree(origin / 'pm-runtime', state / 'pm-runtime', symlinks=True)
            shutil.copytree(venv.parent, Path(selected['environment']).parent, symlinks=True)
            (state / 'facts.json').write_text(json.dumps(facts))
        else:
            bind_runtime(world.hermes_home, key, venv)
        empty.mkdir()
    shim = world.dir / 'gateway'
    shim.write_text('#!/bin/sh\nshift\nexec ' + shlex.quote(binary) + ' --run-module "$@"\n')
    shim.chmod(0o700)
    os.environ.update(HERMES_SRC=str(source), HERMES_PYTHON=str(shim))
    plugin = world.hermes_home / 'plugins' / owner
    env = runtime_env(source, empty)
    if auto:
        install = [binary, 'plugins', 'install', Path(package).as_uri(), '--enable']
        print('$', shlex.join(install), flush=True)
        subprocess.run(install, env=clean_env(world.dir, {**env, 'GIT_ALLOW_PROTOCOL': 'file'}),
                       cwd=world.dir, check=True, timeout=55)
    else:
        if phase == 'bundled':
            shutil.copytree(package, plugin)
        world.write_config({**world.config, 'plugins': {'enabled': [owner] + (['ard-discovery'] if full else []),
                            'entries': {owner + '/runtime': {'allow_gateway_injection': True}}}})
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
    if phase == 'bundled' and not auto:
        def choose(method, params):
            question, = params['questions']
            if method != 'clarify' or question['choices'] != ['Not now', 'Turn on'] or 'ARD' not in question['question']:
                raise ValueError(str(params))
            return {'answers': {'q0': 'Turn on'}}
        gateway.answer = choose
        answer = gateway.request('slash.exec', {'session_id': sid, 'command': owner + '-ard'})['output']
    names = [t['name'] for s in gateway.request('tools.show', {'session_id': sid})['sections'] for t in s['tools']]
    commands = list(gateway.request('commands.catalog', {'session_id': sid})['plugin_commands'])
    def check_gateway():
        if world.requests():
            errors.append('Hermes recorded a model request')
        for line in (world.dir / 'gateway-stderr.log').read_text().splitlines():
            if owner in line and re.search(r'error|failed|duplicate|could not load|\[mcp:feed\]', line, re.I):
                errors.append(line)
    results = {}
    if auto:
        def run(command):
            return gateway.request('slash.exec', {'session_id': sid, 'command': owner + '-' + command})['output']
        results['tasks'] = run('tasks servers')
        results['files'] = run('files describe feed harvest')
        results['grant'] = run('events')
        if any(n.startswith('ev_' + owner + '_') for n in names):
            errors.append('Events enabled without permission to start turns')
        check_gateway()
        world.stop()
        # Exercise the documented profile grant in a separate session. Never
        # execute arbitrary text from the plugin or modify the user's profile.
        grant = [binary, 'config', 'set', 'plugins.entries.' + owner + '/runtime.allow_gateway_injection', 'true']
        subprocess.run(grant, env=clean_env(world.dir, env), cwd=world.dir, check=True, timeout=30)
        gateway = world.start(env)
        sid = world.session()
        names = [t['name'] for s in gateway.request('tools.show', {'session_id': sid})['sections'] for t in s['tools']]
    check_gateway()
    Path(report).write_text(json.dumps(dict(tools=names, commands=commands, answer=answer, errors=errors, **results)))
finally:
    world.close()
