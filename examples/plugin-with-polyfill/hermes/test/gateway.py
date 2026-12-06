"""Native picker requests in a local Hermes gateway."""
import os
from pathlib import Path
import sys
import unittest

PLUGIN = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PLUGIN.parents[2] / 'tools/hermes'))
from harness import World, hermes_paths

COMMAND = 'example-with-polyfill-polyfills'
MANUAL = 'hermes plugins install idosal/AgentPolyfill/polyfills/events/hermes/plugin --enable'


class GatewayPickerTest(unittest.TestCase):
    def make_world(self, config=None):
        self.world = World({'example-with-polyfill': PLUGIN}, extra_config=config)
        self.addCleanup(self.world.close)
        python, _ = hermes_paths()
        self.env = {
            'PATH': str(Path(python).parent) + os.pathsep + os.environ['PATH'],
            'HERMES_INSTALL_STATE_DIR': str(self.world.dir / 'pm-state'),
            'HERMES_DISABLE_LAZY_INSTALLS': '1', 'PYTHONDONTWRITEBYTECODE': '1', 'GIT_ALLOW_PROTOCOL': 'file',
        }

    def start(self, config=None):
        self.make_world(config)
        self.gateway = self.world.start(self.env)
        self.session = self.world.session()

    def slash(self):
        return self.gateway.request('slash.exec', {'session_id': self.session, 'command': COMMAND})['output']

    def picker(self, reply):
        questions = []

        def answer(method, params):
            questions.append((method, params['questions']))
            return reply

        self.gateway.answer = answer
        return questions

    def check_question(self, received):
        self.assertEqual(len(received), 1)
        method, (question,) = received[0]
        self.assertEqual(method, 'clarify')
        self.assertEqual(question['choices'], ['Not now', 'Install'])
        self.assertFalse(question['multi_select'])
        self.assertIn('example-with-polyfill', question['question'])
        self.assertIn('mcp-events from AgentPolyfill (github.com/idosal/AgentPolyfill, an independent community project)',
                      question['question'])

    def test_first_turn_opens_one_picker(self):
        self.start()
        questions = self.picker({'answers': {'q0': 'Not now'}})
        self.world.rules({'when': {'last_role': 'user', 'contains': 'offer_polyfill'},
                          'reply': {'tool': 'offer_polyfill', 'args': {}}})
        self.world.turn(self.session, 'Hello')
        self.check_question(questions)
        self.assertIn(MANUAL, '\n'.join(self.world.tool_texts()))
        self.assertFalse((self.world.hermes_home / 'plugins/mcp-events').exists())
        self.assertIn('no new', self.slash())
        self.assertEqual(len(questions), 1)

    def test_slash_dismissal_survives_a_new_session(self):
        self.start()
        questions = self.picker({})
        self.assertIn(MANUAL, self.slash())
        self.session = self.world.session()
        self.assertIn('no new', self.slash())
        self.check_question(questions)
        self.assertFalse(self.world.requests())
        self.assertFalse((self.world.hermes_home / 'plugins/mcp-events').exists())

    def test_unattended_turn_leaves_the_offer_for_later(self):
        self.make_world()
        self.world.rules({'when': {'last_role': 'user', 'contains': 'offer probe'},
                          'reply': {'tool': 'offer_polyfill', 'args': {}}})
        result = self.world.oneshot('offer probe', self.env, timeout=60)
        self.assertEqual(result.returncode, 0)
        self.assertNotIn(COMMAND, '\n'.join(self.world.user_messages()))
        self.assertIn(MANUAL, '\n'.join(self.world.tool_texts()))
        state = self.world.hermes_home / 'plugin-data/example-with-polyfill/state.json'
        self.assertFalse(state.exists())
        self.assertFalse((self.world.hermes_home / 'plugins/mcp-events').exists())

    def test_approvals_off_refuses_a_model_call(self):
        self.start(config={'approvals': {'mode': 'off'}})
        questions = self.picker({'answers': {'q0': 'Install'}})
        self.world.rules({'when': {'last_role': 'user', 'contains': 'Hello'},
                          'reply': {'tool': 'offer_polyfill', 'args': {}}})
        self.world.turn(self.session, 'Hello')
        self.assertFalse(questions)
        self.assertNotIn(COMMAND, '\n'.join(self.world.user_messages()))
        self.assertIn(MANUAL, '\n'.join(self.world.tool_texts()))
        self.assertFalse((self.world.hermes_home / 'plugins/mcp-events').exists())


if __name__ == '__main__':
    unittest.main()
