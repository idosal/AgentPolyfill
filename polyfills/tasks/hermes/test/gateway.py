"""Exercise the installed plugin in an isolated Hermes gateway with a local Tasks server."""
import json
from pathlib import Path
import re
import shutil
import sys
import tempfile
import time

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE.parents[2] / 'tools/hermes'))
from harness import World

with tempfile.TemporaryDirectory() as tmp:
    log = Path(tmp) / 'calls'
    world = World({'mcp-tasks': HERE / 'plugin'}, entries={'mcp-tasks': {
        'settings': {'servers': ['jobs']}, 'allow_gateway_injection': True}},
        mcp_servers={'jobs': {'command': shutil.which('node'), 'args': [
            str(HERE.parent / 'codex/test/fixture-tasks-server.mjs')], 'env': {'FIXTURE_LOG': str(log)}}})
    try:
        gateway = world.start()
        created = gateway.request('session.create', {})
        session = created['session_id']
        def command(text, sid=session):
            return gateway.request('slash.exec', {'session_id': sid, 'command': 'mcp-tasks ' + text})['output']

        def calls(method):
            return [m for line in log.read_text().splitlines() if (m := json.loads(line))['method'] == method]

        assert 'jobs' in command('servers')
        # Hermes falls back to the legacy config subtree when settings omit the key.
        plugin_entry = world.config['plugins']['entries']['mcp-tasks']
        plugin_entry['settings'] = {}
        plugin_entry['config'] = {'servers': []}
        world.write_config(world.config)
        assert 'settings.servers' in command('servers'), 'legacy empty grant admitted jobs'
        del plugin_entry['config']
        plugin_entry['settings'] = {'servers': ['jobs']}
        world.write_config(world.config)
        gateway.answer = lambda method, params: {'answers': {'q0': 'Decline'}}
        command('start jobs ask {}')
        assert not calls('tools/call')
        def dismiss_model_form(prompt, tool, args, expected):
            questions = []
            def dismiss(method, params):
                assert method == 'clarify' and params.get('session_id') == session
                q, = params['questions']
                questions.append(q['question'])
                if q['choices'] and 'Decline' in q['choices']:
                    return {'outcome': 'submitted', 'answers': {q['qid']: 'Decline'}}
                return {'outcome': 'cancelled', 'answers': {}}
            gateway.answer = dismiss
            world.rules({'when': {'last_role': 'user', 'contains': prompt}, 'reply': {'tool': tool, 'args': args}})
            world.turn(session, prompt)
            assert len(questions) == 1 and expected in questions[0], questions

        dismiss_model_form('Start the ask job.', 'start_task', {'server': 'jobs', 'tool': 'ask'}, 'Tool: ask')
        assert not calls('tools/call')
        gateway.answer = lambda method, params: {'answers': {'q0': 'Approve'}}
        wake_from = len(gateway.events)
        start = command('start jobs ask {}')
        match = re.search(r't-[0-9a-f]{6}', start)
        assert match, start
        task = match[0]
        assert task not in command('list', world.session())
        for _ in range(35):
            if 'waiting for input' in command('get ' + task):
                break
            time.sleep(.4)
        world.wait_turn(session, wake_from, timeout=20)
        query = command('input ' + task)
        assert 'name' in query and 'JSON' in query, query
        command('input ' + task + ' {"name":7}')
        assert not calls('tasks/update')
        dismiss_model_form('Ask for my answer.', 'provide_task_input', {'task': task}, 'What is your name?')
        assert not calls('tasks/update')
        gateway.answer = lambda method, params: {'answers': {'q0': 'Decline'}}
        assert 'Nothing was sent' in command('input ' + task + ' Luca')
        assert not calls('tasks/update')
        print('Full plugin: model start declined, model answer closed, slash answer declined; zero upstream writes for all three.')
        gateway.answer = lambda method, params: {'answers': {'q0': 'Approve'}}
        reply = command('input ' + task + ' Luca')
        assert 'Sent 1' in reply, reply
        for _ in range(35):
            final = command('result ' + task)
            if 'Hello, Luca!' in final:
                break
            time.sleep(.4)
        assert 'Hello, Luca!' in final, final
        assert len(calls('tools/call')) == len(calls('tasks/update')) == 1
        world.stop()
        gateway = world.start()
        resumed = gateway.request('session.resume', {'session_id': created['stored_session_id']})
        restored = command('result ' + task, resumed['session_id'])
        assert 'Hello, Luca!' in restored, restored
        world.config['plugins']['entries']['mcp-tasks']['settings']['servers'] = []
        world.write_config(world.config)
        command('start jobs ask {}', resumed['session_id'])
        assert len(calls('tools/call')) == 1
        print('Hermes gateway verified consent, isolation, input, wake, restart, and grant revocation.')
    finally:
        world.close()
