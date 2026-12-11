"""The Hermes context, its question surfaces and the plugin commands they call."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
from types import ModuleType, SimpleNamespace
import unittest
from unittest.mock import patch

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE))
import _offer_polyfill as offer

EVENTS = 'mcp-events'
SKILLS = 'mcp-skills'
FILES = 'mcp-files'
CMD = 'example-with-polyfill-polyfills'
LIST = ['hermes', 'plugins', 'list', '--json']


def install(extension):
    return ['hermes', 'plugins', 'install', f'idosal/AgentPolyfill/polyfills/{extension}/hermes/plugin', '--enable']


def row(name, status='enabled', source='user'):
    return dict(name=name, status=status, version='0.2.0', description='Plugin description', source=source, removed=None)


class State(dict):
    def set(self, key, value):
        self[key] = value


def registration(kind, key, plugin_key):
    return SimpleNamespace(kind=kind, key=key, release=lambda: None, plugin_key=plugin_key,
                           persistent=False, hold_stream=False, publish=None, active=True)


class Context:
    def __init__(self, home):
        self.plugin_id = 'example-with-polyfill'
        self.manifest = SimpleNamespace(name=self.plugin_id)
        self.wants(EVENTS)
        self.state = State()
        self.state.data_dir = home / 'plugin-data' / self.plugin_id
        self.loaded = set()
        self.tools, self.commands, self.hooks = {}, {}, {}
        self.questions, self.notices = [], []
        self.answer = 'Not now'

    def wants(self, *names):
        self.manifest.requires_plugins = [dict(id=name, version_range=None) for name in names]

    def register_tool(self, *, name, toolset, schema, handler, **kwargs):
        self.tools[name] = handler
        return registration('tool', name, self.plugin_id)

    def register_hook(self, hook_name, callback):
        self.hooks[hook_name] = callback
        return registration('hook', hook_name, self.plugin_id)

    def register_command(self, name, handler, description=''):
        self.commands[name] = handler
        return registration('command', name, self.plugin_id)

    def has_plugin(self, name):
        return name in self.loaded

    def ask_choice(self, question, choices):
        self.questions.append((question, choices))
        return self.answer

    def post_message(self, text):
        self.notices.append(text)
        return SimpleNamespace(ok=True, error=None, pending=False, message_id='message-1',
                               result={'ok': True, 'message_id': 'message-1'})


class SessionTest(unittest.TestCase):
    def test_legacy_tui_uses_bound_source(self):
        gateway = ModuleType('gateway')
        source = ModuleType('gateway.session_context')
        source.bound_session_env = lambda key: 'tui' if key == 'HERMES_SESSION_SOURCE' else ''
        gateway.session_context = source
        ctx = SimpleNamespace(session_surface=lambda: '', in_delegated_child=lambda: False,
                              fork_origin=lambda: '', turn_origin=lambda: None)
        with patch.dict(sys.modules, {'gateway': gateway, 'gateway.session_context': source}), \
                patch.object(offer, '_local_viewer', return_value=True):
            self.assertTrue(offer._interactive(ctx))
            ctx.session_surface = lambda: 'webhook'
            self.assertFalse(offer._interactive(ctx))

    def test_bypass_modes_and_unknown_gate(self):
        approval = ModuleType('approval')
        context = SimpleNamespace(get_current_session_key=lambda: 'chat',
                                  _is_single_query_approval_context=lambda: False,
                                  _is_cron_approval_context=lambda: False)
        gate = SimpleNamespace(_yolo_active=lambda: False, is_approval_bypass_active_for_session=lambda key: False)
        approval.context, approval.gate = context, gate
        with patch.dict(sys.modules, {'approval': approval}):
            self.assertTrue(offer._approvals_on())
            for obj, method in [(gate, '_yolo_active'), (gate, 'is_approval_bypass_active_for_session'),
                                (context, '_is_single_query_approval_context'), (context, '_is_cron_approval_context')]:
                with patch.object(obj, method, return_value=True):
                    self.assertFalse(offer._approvals_on())
            with patch.dict('os.environ', {'HERMES_PLUGIN_HOST_PROCESS': '1'}):
                self.assertFalse(offer._approvals_on())
            del approval.gate
            self.assertFalse(offer._approvals_on())


class RegistrationTest(unittest.TestCase):
    # The helper is optional. A host interface it cannot use must not stop
    # the plugin that calls it from loading.
    def register(self, ctx, **home):
        with patch.object(offer, '_home', **home):
            offer.offer_polyfills(ctx)

    def test_a_missing_host_interface_leaves_the_plugin_loading(self):
        with tempfile.TemporaryDirectory() as tmp:
            self.register(Context(Path(tmp)), side_effect=ImportError('hermes_constants moved'))

    def test_an_unreadable_plugin_name_leaves_the_plugin_loading(self):
        with tempfile.TemporaryDirectory() as tmp:
            ctx = Context(Path(tmp))
            ctx.plugin_id = None
            ctx.manifest = SimpleNamespace(name=None, requires_plugins=[])
            self.register(ctx, return_value=Path(tmp))
            self.assertEqual(ctx.tools, {})

    def test_a_refused_registration_leaves_the_plugin_loading(self):
        with tempfile.TemporaryDirectory() as tmp:
            ctx = Context(Path(tmp))
            ctx.register_tool = lambda **kw: (_ for _ in ()).throw(RuntimeError('toolset is closed'))
            self.register(ctx, return_value=Path(tmp))


class OfferTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name)
        self.ctx = Context(self.home)
        self.rows, self.calls = [], []
        self.bad_list, self.install_fails, self.activation = None, False, True
        self.patch('_home', return_value=self.home)
        self.attended = self.patch('_interactive', return_value=True)
        self.allowed = self.patch('_approvals_on', return_value=True)
        self.picker = self.patch('_command_picker', return_value=True)
        self.ask = self.patch('_tool_picker', return_value=self.form)
        self.reply = {'answers': {'q0': 'Install'}, 'outcome': 'submitted'}
        self.addCleanup(patch.stopall)
        patch.object(subprocess, 'run', side_effect=self.run_command).start()
        offer.offer_polyfills(self.ctx)

    def patch(self, name, **kw):
        return patch.object(offer, name, **kw).start()

    def form(self, questions):
        question, = questions
        self.assertEqual(question['qid'], 'q0')
        self.assertIs(question['multi_select'], False)
        self.ctx.questions.append((question['question'], question['choices']))
        return self.reply

    def run_command(self, args, **kwargs):
        self.assertIsInstance(args, list)
        self.assertFalse(kwargs.get('shell'))
        self.assertEqual(kwargs['stdin'], subprocess.DEVNULL)
        self.assertEqual(Path(kwargs['env']['HERMES_HOME']), self.home)
        self.calls.append(args)
        if args == LIST:
            if isinstance(self.bad_list, Exception):
                raise self.bad_list
            return subprocess.CompletedProcess(args, 0, self.bad_list or json.dumps(self.rows), '')
        packages = {tuple(install(folder)): name for folder, name in [('events', EVENTS), ('skills', SKILLS), ('files', FILES)]}
        self.assertIn(tuple(args), packages)
        if self.install_fails:
            return subprocess.CompletedProcess(args, 1, 'Security scan flagged this plugin', '')
        name = packages[tuple(args)]
        self.rows.append(row(name))
        if self.activation:
            self.ctx.loaded.add(name)
        return subprocess.CompletedProcess(args, 0, 'Plugin enabled.', '')

    def first(self, first=True):
        return self.ctx.hooks['pre_llm_call'](session_id='chat', is_first_turn=first, platform='tui')

    def tool(self, args=None):
        params = {} if args is None else args
        directive = self.ctx.hooks['pre_tool_call'](tool_name='offer_polyfill', args=params, session_id='chat')
        if directive:
            self.assertEqual(directive['action'], 'block')
            return directive['message']
        return json.loads(self.ctx.tools['offer_polyfill'](params, session_id='chat'))

    def slash(self):
        return self.ctx.commands[CMD]('', session_id='chat')

    def test_first_turn_names_tool_and_command_without_asking(self):
        context = self.first()['context']
        self.assertIn('offer_polyfill', context)
        self.assertIn('/' + CMD, context)
        self.assertIsNone(self.first(False))
        self.assertFalse(self.ctx.questions)
        self.assertNotIn(install('events'), self.calls)

    def test_native_tool_question_and_yes(self):
        self.tool()
        question, choices = self.ctx.questions[0]
        for text in (self.ctx.plugin_id, EVENTS, 'AgentPolyfill (github.com/idosal/AgentPolyfill, an independent community project)'):
            self.assertIn(text, question)
        self.assertEqual(choices, ['Not now', 'Install'])
        self.assertEqual(self.calls.count(install('events')), 1)
        self.assertIn('next session', '\n'.join(self.ctx.notices).lower())

    def test_slash_uses_the_same_question_without_a_model(self):
        self.ctx.answer = 'Install'
        self.assertIn('next session', self.slash().lower())
        self.assertEqual(self.ctx.questions[0][1], ['Not now', 'Install'])
        self.assertEqual(self.calls.count(install('events')), 1)
        self.ask.assert_not_called()

    def test_once_after_each_answer_across_both_routes(self):
        for answer in ('Install', 'Not now', None):
            for path in ('slash', 'tool'):
                with self.subTest(answer=answer, path=path):
                    self.ctx.state.clear()
                    self.ctx.questions.clear()
                    self.ctx.notices.clear()
                    self.calls.clear()
                    self.ctx.answer = answer
                    self.reply = {'answers': {'q0': answer}, 'outcome': 'submitted' if answer else 'cancelled'}
                    result = self.slash() if path == 'slash' else self.tool()
                    self.assertEqual(install('events') in self.calls, answer == 'Install')
                    if answer != 'Install':
                        self.assertIn(' '.join(install('events')), str(result) + '\n'.join(self.ctx.notices))
                    self.rows.clear()
                    self.ctx.loaded.clear()
                    self.slash()
                    self.tool()
                    self.assertIsNone(self.first())
                    self.assertEqual(len(self.ctx.questions), 1)

    def test_installed_turned_off_or_other_source(self):
        for status, source in [('enabled', 'user'), ('disabled', 'user'), ('not enabled', 'bundled'), ('enabled', 'entrypoint')]:
            with self.subTest(status=status, source=source):
                self.ctx.state.clear()
                self.rows = [row(EVENTS, status, source)]
                self.slash()
                self.rows.clear()
                self.slash()
                self.assertFalse(self.ctx.questions)

    def test_loaded_copy_or_disabled_directory(self):
        self.ctx.loaded.add(EVENTS)
        self.slash()
        self.ctx.state.clear()
        self.ctx.loaded.clear()
        (self.home / 'plugins' / EVENTS).mkdir(parents=True)
        self.slash()
        self.assertFalse(self.ctx.questions)

    def test_suffix_is_not_a_match(self):
        self.rows = [row('other-mcp-events')]
        self.slash()
        self.assertEqual(len(self.ctx.questions), 1)

    def test_one_question_for_several_missing_names(self):
        self.ctx.wants(EVENTS, SKILLS, FILES, EVENTS)
        self.tool()
        question, = self.ctx.questions
        for name in [EVENTS, SKILLS, FILES]:
            self.assertIn(name, question[0])
        self.assertEqual([c for c in self.calls if c != LIST], [install('events'), install('skills'), install('files')])

    def test_only_missing_and_known_names_reach_question_or_command(self):
        self.ctx.wants(EVENTS, SKILLS, '../../pwn', 'MCP-EVENTS', 'acme-release', 'mcp-events\n', None)
        self.rows = [row(EVENTS)]
        self.tool()
        question, _ = self.ctx.questions[0]
        for name in [EVENTS, 'pwn', 'MCP-EVENTS', 'acme-release']:
            self.assertNotIn(name, question)
        self.assertEqual([c for c in self.calls if c != LIST], [install('skills')])

    def test_no_valid_names_do_nothing(self):
        self.ctx.wants('--enable', 'mcp-events;touch x', 'mcp-apps', 'another-plugin')
        self.slash()
        self.assertEqual(self.calls, [])
        self.assertFalse(self.ctx.questions)

    def test_unattended_and_absent_picker_wait_for_a_person(self):
        self.attended.return_value = False
        self.assertIsNone(self.first())
        self.tool()
        self.picker.return_value = False
        self.slash()
        self.assertFalse(self.ctx.state)
        self.assertFalse(self.ctx.questions)
        self.attended.return_value = True
        self.ask.return_value = None
        self.assertIn('/' + CMD, str(self.tool()) + '\n'.join(self.ctx.notices))
        self.assertFalse(self.ctx.state)
        self.picker.return_value = True
        self.slash()
        self.assertEqual(len(self.ctx.questions), 1)

    def test_bypassed_approvals_never_install(self):
        self.allowed.return_value = False
        self.assertIsNone(self.first())
        result = self.tool()
        self.assertIn(' '.join(install('events')), str(result))
        self.assertFalse(self.ctx.state)
        self.assertFalse(self.ctx.questions)
        self.assertNotIn(install('events'), self.calls)

    def test_undelivered_or_timed_out_tool_picker_does_not_spend_the_offer(self):
        for outcome in ['undelivered', 'timed_out']:
            self.reply = {'answers': {}, 'outcome': outcome}
            self.tool()
            self.assertFalse(self.ctx.state)
        self.reply = {'answers': {'q0': 'Install'}, 'outcome': 'submitted'}
        self.tool()
        self.assertEqual(self.calls.count(install('events')), 1)

    def test_tool_cannot_supply_the_answer_or_names(self):
        self.tool({'answer': 'Install', 'names': ['mcp-skills']})
        self.assertFalse(self.ctx.questions)
        self.assertFalse(self.ctx.state)
        self.assertFalse([c for c in self.calls if c != LIST])

    def test_incomplete_picker_result_defers(self):
        for result in ([], ['Install'], {'answers': ['Install'], 'outcome': 'submitted'},
                       {'outcome': 'submitted'}, {'answers': {'q0': 'Install'}, 'outcome': 'undelivered'}):
            with self.subTest(result=result):
                self.reply = result
                self.tool()
                self.assertFalse(self.ctx.state)
                self.assertNotIn(install('events'), self.calls)

    def test_missing_dependency_in_activation_summary_needs_a_restart(self):
        self.activation = False
        self.ctx.answer = 'Install'
        summaries = []
        activation = ModuleType('hermes_cli.plugins_activation')
        def load(name):
            summaries.append(name)
            return {'name': name, 'key': name, 'activated_now': {}, 'deferred': {},
                    'missing_dependencies': ['missing-package']}
        activation.load_and_go_live = load
        with patch.dict(sys.modules, {'hermes_cli.plugins_activation': activation}):
            self.assertIn('hermes gateway restart', self.slash())
        self.assertEqual(summaries, [EVENTS])

    def test_broken_inventory_defers(self):
        for bad in (FileNotFoundError(), 'unavailable', '{}', '[{}]', '[{"name": null}]'):
            self.bad_list = bad
            self.assertIsNone(self.first())
            self.slash()
            self.assertFalse(self.ctx.questions)
            self.assertFalse(self.ctx.state)
        self.bad_list = None
        self.slash()
        self.assertEqual(len(self.ctx.questions), 1)

    def test_two_sessions_share_one_open_offer(self):
        def considering(question, choices):
            self.ctx.questions.append((question, choices))
            self.assertIn('Another session', str(self.tool()))
            return 'Not now'

        self.ctx.ask_choice = considering
        self.slash()
        self.assertEqual(len(self.ctx.questions), 1)
        self.assertFalse([c for c in self.calls if c != LIST])

    def test_new_requirement_after_an_earlier_install_needs_its_own_answer(self):
        self.ctx.answer = 'Install'
        self.slash()
        self.ctx.wants(EVENTS, SKILLS)
        self.ctx.answer = 'Not now'
        self.slash()
        self.assertEqual(len(self.ctx.questions), 2)
        self.assertNotIn(EVENTS, self.ctx.questions[-1][0])
        self.assertIn(SKILLS, self.ctx.questions[-1][0])
        self.assertNotIn(install('skills'), self.calls)

    def test_profile_change_while_choosing_cannot_apply_the_answer(self):
        home = self.home
        def switched_profile(question, choices):
            self.patch('_home', return_value=home / 'another-profile')
            return 'Install'
        self.ctx.ask_choice = switched_profile
        self.slash()
        self.assertNotIn(install('events'), self.calls)
        self.assertFalse(self.ctx.state)

    def test_copy_installed_while_the_question_is_open(self):
        def answered(question, choices):
            self.rows.append(row(EVENTS, 'disabled', 'git'))
            return 'Install'
        self.ctx.ask_choice = answered
        self.slash()
        self.assertNotIn(install('events'), self.calls)

    def test_install_failure_and_load_failure(self):
        self.ctx.answer = 'Install'
        self.install_fails = True
        notice = self.slash()
        self.assertIn(' '.join(install('events')), notice)
        self.assertIn('security', notice.lower())
        self.assertFalse(self.ctx.loaded)
        self.slash()
        self.assertEqual(self.calls.count(install('events')), 1)
        self.ctx.state.clear()
        self.install_fails = False
        self.activation = False
        notice = self.slash()
        self.assertIn('hermes gateway restart', notice)
        self.assertIn('next session', notice.lower())


if __name__ == '__main__':
    unittest.main()
