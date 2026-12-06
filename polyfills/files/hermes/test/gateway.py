"""The installed plugin in a real Hermes gateway (tools/hermes/harness.py): its own home, a scripted model,
loopback only, and the Files fixture server over streamable HTTP. /mcp-files runs as Hermes runs a slash command,
and the question is answered in Hermes's own chooser."""
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.request

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE.parents[2] / 'tools/hermes'))
from harness import World  # noqa: E402

FIXTURE = HERE.parent / 'codex/test/fixture-files-server.mjs'
TOKEN = 'the-token-in-the-config'
NO, YES, MORE = 'Do not call it', 'Call it and save its files', 'Show the rest'


def questions(value):
    """The chooser's questions in a request the gateway sends: (text, choices)."""
    if isinstance(value, dict):
        if isinstance(value.get('question'), str):
            yield value['question'], value.get('choices') or []
        for v in value.values():
            yield from questions(v)
    elif isinstance(value, list):
        for v in value:
            yield from questions(v)

with tempfile.TemporaryDirectory() as tmp:
    log = Path(tmp) / 'calls'
    log.touch()
    fixture = subprocess.Popen([shutil.which('node'), str(FIXTURE), '--http', '0'], stdout=subprocess.PIPE, text=True,
                               env={**os.environ, 'FIXTURE_LOG': str(log)})
    url = fixture.stdout.readline().strip()
    assert url.startswith('http://127.0.0.1:'), url
    orders = urllib.request.urlopen(url.replace('/mcp', '/downloads/orders')).read().decode()
    world = World({'mcp-files': HERE / 'plugin'}, entries={'mcp-files': {'settings': {'servers': ['shop', 'filtered', 'off_by_flag', 'disabled', 'rejected']}}},
                  mcp_servers={'shop': {'url': url, 'headers': {'Authorization': f'Bearer {TOKEN}'}},
                               # Harmless command with a literal indicator Hermes's pre-spawn filter rejects.
                               'rejected': {'command': 'echo', 'args': ['hermes-0day']},
                               'off_by_flag': {'url': url, 'enabled': 0}, 'disabled': {'url': url, 'disabled': 1},
                               'filtered': {'url': url, 'tools': {'include': ['export_orders']}}})
    try:
        gateway = world.start()
        session = gateway.request('session.create', {})['session_id']
        asked = []

        def answer_with(label, early=MORE):
            """Answers each part before the last with `early`, and the last with `label` (None: no answer)."""
            def answer(method, params):
                text, choices = next(questions(params))
                asked.append(text)
                picked = early if MORE in choices else label
                return {'answers': {'q0': picked}} if picked else {}
            return answer

        def whole():
            """The question of the latest command, as its parts showed it, without their headings and line breaks."""
            parts = asked[:]
            asked.clear()
            return ''.join(re.sub(r'^mcp-files \(part \d+ of \d+\)\n', '', t).replace('\n', '') for t in parts), len(parts)

        def command(text, sid=None):
            return gateway.request('slash.exec', {'session_id': sid or session, 'command': 'mcp-files ' + text}, timeout=120)['output']

        def plugin_connections():
            """The connections the plugin opened: on revision 2026-07-28, each begins with server/discover."""
            return [m for line in log.read_text().splitlines()
                    if (m := json.loads(line))['method'] == 'server/discover'
                    and m['params']['_meta']['io.modelcontextprotocol/clientInfo']['name'] == 'mcp-files-hermes']

        def calls():
            return [m for line in log.read_text().splitlines() if (m := json.loads(line))['method'] == 'tools/call']

        listed = command('servers')
        assert re.search(r'^- shop: tools: .*\bexport_orders\b', listed, re.M), listed
        assert re.search(r'^- filtered: left alone: Hermes limits this server', listed, re.M), listed
        for name in ('off_by_flag', 'disabled'):
            assert f'- {name}: left alone: it is switched off' in listed, listed
        assert '- rejected: left alone: Hermes rejected' in listed, listed
        assert 'export_orders' in command('describe shop export_orders')
        assert '/mcp-files servers' in command('call shop')
        assert 'JSON object' in command('call shop export_orders [1]')

        # No: nothing is called, and the question showed the server, the tool, its arguments and where files go.
        gateway.answer = answer_with(NO)
        said = command('call shop export_orders {"note":"October"}')
        assert not calls(), said
        question, _ = whole()
        for part in ('Call export_orders on the MCP server "shop"', 'October', 'mcp-files/downloads'):
            assert part in question, (part, question)
        assert TOKEN not in question

        # A long question comes in parts, and only the last offers to call: "Do not call it" on an earlier one is a no.
        long = json.dumps({'note': ' '.join(f'word{i}' for i in range(200))})
        gateway.answer = answer_with(YES, early=YES)
        command('call shop export_orders ' + long)
        assert whole()[1] == 1 and not calls()
        gateway.answer = answer_with(YES, early=NO)
        command('call shop export_orders ' + long)
        _, shown = whole()
        assert shown == 1 and not calls()
        gateway.answer = answer_with(NO)
        command('call shop export_orders ' + long)
        question, shown = whole()
        assert shown >= 3 and 'word0' in question and 'word199' in question and not calls(), (shown, question)

        # No answer at all (the chooser closed or timed out) is not a yes either.
        gateway.answer = answer_with(None)
        command('call shop export_orders {"note":"October"}')
        assert not calls()

        # Yes: one call, and the file is saved privately in the plugin's folder, with no secret in the reply.
        gateway.answer = answer_with(YES)
        said = command('call shop export_orders {"note":"October"}')
        saved = re.search(r'^- saved: "([^"]+)"', said, re.M)
        assert saved, said
        path = Path(saved[1])
        assert path.name == 'orders.csv' and path.read_text() == orders, said
        assert (world.hermes_home / 'mcp-files' / 'downloads') in path.parents, path
        assert path.stat().st_mode & 0o777 == 0o600
        assert len(calls()) == 1
        for secret in (TOKEN, '/downloads/orders', 'a-file-token'):
            assert secret not in said, secret

        # Another session has a connection of its own to the server.
        assert len(plugin_connections()) == 1
        assert 'shop' in command('servers', gateway.request('session.create', {})['session_id'])
        assert len(plugin_connections()) == 2

        # Taken off the plugin's list, the server is not called again, even after a yes.
        world.config['plugins']['entries']['mcp-files']['settings']['servers'] = []
        world.write_config(world.config)
        said = command('call shop export_orders {"note":"October"}')
        assert len(calls()) == 1 and 'shop' in said, said
        assert fixture.poll() is None, 'the fixture server stopped'

        # The plugin's settings come from its entry: named again, with `dir`, the next file goes there.
        world.config['plugins']['entries']['mcp-files']['settings'] = {'servers': ['shop'], 'dir': str(Path(tmp) / 'saved')}
        world.write_config(world.config)
        said = command('call shop export_orders {"note":"October"}')
        saved = re.search(r'^- saved: "([^"]+)"', said, re.M)
        assert saved and (Path(tmp) / 'saved').resolve() in Path(saved[1]).resolve().parents, said
        assert len(calls()) == 2

        # Without a `servers` list, every server Hermes has is used; `skip` leaves one out.
        world.config['plugins']['entries']['mcp-files']['settings'] = {}
        world.write_config(world.config)
        listed = command('servers')
        assert 'shop: tools:' in listed, listed
        world.config['plugins']['entries']['mcp-files']['settings'] = {'skip': ['shop']}
        world.write_config(world.config)
        listed = command('servers')
        assert 'shop: tools:' not in listed and 'settings.skip' in listed, listed
        print('Hermes gateway: /mcp-files asked in Hermes\'s chooser, in parts, called once on yes, saved the file, kept sessions apart, stopped when the server was taken off, followed its settings, and used every server unless told otherwise.')
    finally:
        world.close()
        fixture.kill()
        fixture.wait()
        fixture.stdout.close()

# Deterministic ordering, reset and lapse tests use the installed bundle and local fixtures.
subprocess.run([sys.executable, "-m", "unittest", "discover", "-s", "test", "-p", "test_*.py", "-v"],
               cwd=HERE, check=True)
