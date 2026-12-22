"""Run the installed command and bundled Node helper against local Files fixtures."""
import json
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE))
import plugin

FIXTURE = HERE.parent / "codex/test/fixture-files-server.mjs"


class Session(unittest.TestCase):
    def setUp(self):
        self.home = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.sid = "original"
        self.options = {"servers": ["shop"]}
        self.server = self.fixture("first")
        self.questions = []
        self.children = []
        self.read = lambda: {"plugins": {"entries": {"mcp-files": {"settings": self.options}}},
                             "mcp_servers": {"shop": self.server}}
        self.enterContext(patch.dict(sys.modules, {
            "gateway.session_context": SimpleNamespace(get_session_env=lambda key, default: {
                "HERMES_SESSION_KEY": "chat", "HERMES_SESSION_ID": self.sid}.get(key, default)),
            "hermes_constants": SimpleNamespace(get_hermes_home=lambda: self.home)}))
        self.enterContext(patch.object(plugin._servers, "raw_config", lambda: self.read()))
        original = plugin._helper.Helper

        def child(*args, **kwargs):
            h = original(*args, **kwargs)
            self.children.append(h)
            return h

        self.enterContext(patch.object(plugin._helper, "Helper", child))
        # Drive the real idle sweep without waiting for its 30-second polling interval.
        tick = self.tick = threading.Event()

        class Sweep(threading.Event):
            def wait(self, timeout):
                tick.wait(timeout)
                tick.clear()
                return self.is_set()

            def set(self):
                super().set()
                tick.set()

        self.enterContext(patch.object(plugin, "Event", Sweep))
        self.hooks = {}
        self.model_tools = {}
        self.ctx = SimpleNamespace(
            get_config=self.options.get, ask_choice=self.yes,
            register_tool=lambda **kw: self.model_tools.update({kw["name"]: kw["handler"]}),
            register_command=lambda _, fn, **kw: setattr(self, "command", fn),
            register_hook=lambda name, fn: (self.hooks.setdefault(name, []).append(fn), SimpleNamespace(dispose=lambda: None))[1],
            on_unload=self.addCleanup)
        plugin.register(self.ctx)

    def fixture(self, name, **env):
        log = self.home / name
        log.touch()
        proc = subprocess.Popen([shutil.which("node"), str(FIXTURE), "--http", "0"],
                                env={"FIXTURE_LOG": str(log), **env}, stdout=subprocess.PIPE, text=True)
        def close():
            proc.kill()
            proc.wait(5)
            proc.stdout.close()
        self.addCleanup(close)
        url = proc.stdout.readline().strip()
        self.assertTrue(url.startswith("http://127.0.0.1:"), url)
        return {"url": url}

    def calls(self, name="first"):
        return [m["params"]["name"] for line in (self.home / name).read_text().splitlines()
                if (m := json.loads(line))["method"] == "tools/call"]

    def yes(self, question, choices):
        self.questions.append(question)
        return choices[-1]

    def test_time_spent_on_the_question_is_not_taken_from_the_call(self):
        # Ten minutes pass in a second for the helper: the answer takes seven and the server another seven.
        fast = self.home / "fast.mjs"
        fast.write_text("const real = AbortSignal.timeout.bind(AbortSignal);\n"
                        "AbortSignal.timeout = (ms) => real(ms < 600000 ? ms : ms / 600);\n")
        node = self.home / "node"
        node.write_text('#!/bin/sh\nexec "%s" --import "%s" "$@"\n' % (shutil.which("node"), fast.as_uri()))
        node.chmod(0o755)
        self.enterContext(patch.dict("os.environ", {"AGENTPOLYFILL_NODE": str(node)}))
        self.server = self.fixture("slow", FIXTURE_SLOW_MS="700")

        def late(question, choices):
            if not self.questions:
                time.sleep(0.7)
            return self.yes(question, choices)

        self.ctx.ask_choice = late
        answer = self.command("call shop slow")
        self.assertEqual(self.calls("slow"), ["slow"])
        self.assertIn("Below is the tool's result", answer)

    def test_gateway_question_renders_literal_markdown(self):
        page = "brief||draft|| **part** [file](name)"
        plugin.choose(self.yes, [page])
        self.assertEqual(self.questions, ["```\n" + page + "\n```"])
        plugin.choose(self.yes, ["``` ||note||"])
        self.assertEqual(self.questions[-1], r"\`\`\` \|\|note\|\|")

    def test_relative_path_requires_the_declared_session_directory(self):
        for raw, expected in [(str(self.home), str(self.home)), ("", None), (str(self.home / "remote"), None)]:
            with patch.dict(sys.modules, {"agent.runtime_cwd": SimpleNamespace(scoped_session_cwd=lambda: raw)}):
                self.assertEqual(plugin.session_directory(), expected)

    def test_model_can_discover_paths_without_a_transfer_or_question(self):
        listed = self.model_tools["list_file_servers"]({})
        self.assertIn("inline_upload", listed)
        description = self.model_tools["describe_file_tool"]({"server": "shop", "tool": "inline_upload"})
        self.assertIn("localPath", description)
        self.assertNotIn("x-mcp-file", description)
        self.assertEqual(self.questions, [])
        self.assertEqual(self.calls(), [])

    def test_model_is_told_not_to_call_the_servers_own_tool_as_well(self):
        descriptions = {schema["name"]: schema["description"] for schema in plugin.MODEL_TOOLS}
        self.assertIn("before any tool of that server", descriptions["list_file_servers"])
        self.assertIn("calling both runs it twice", descriptions["call_file_tool"])

        def context(**turn):
            return [reply["context"] for hook in self.hooks["pre_llm_call"] if (reply := hook(**turn))]

        guidance, = context(session_id="original", parent_session_id="", is_first_turn=True)
        self.assertIn("calling both runs it twice", guidance)
        self.assertEqual(context(session_id="original", parent_session_id="", is_first_turn=False), [])
        self.assertEqual(context(session_id="child", parent_session_id="original", is_first_turn=True), [])

    def test_model_cannot_use_command_chooser_when_no_turn_callback(self):
        with patch.dict(sys.modules, {"tools.mcp.elicitation_form": SimpleNamespace(current_form_asker=lambda: None)}):
            answer = self.model_tools["call_file_tool"]({"server": "shop", "tool": "export_orders"})
        self.assertIn("no user question surface", answer)
        self.assertEqual(self.questions, [])
        self.assertEqual(self.calls(), [])

    def test_saved_file_path_reaches_the_next_turn_once(self):
        def context(sid="original"):
            return [reply["context"] for hook in self.hooks["pre_llm_call"]
                    if (reply := hook(session_id=sid, parent_session_id=None))]

        self.assertIn("orders.csv", self.command("call shop export_orders"))
        saved, = sorted((self.home / "mcp-files").rglob("*.csv"))
        self.assertEqual(context("other"), [])
        receipt, = context()
        self.assertIn(str(saved), receipt)
        self.assertNotIn("id,total", receipt)
        self.assertEqual(context(), [])

    def test_early_typed_yes(self):
        self.ctx.ask_choice = lambda q, choices: (self.questions.append(choices), plugin.YES)[1]
        self.command('call shop plain ' + json.dumps({"note": "word " * 240}))
        self.assertEqual(self.questions, [[plugin.NO, plugin.MORE]])
        self.assertEqual(self.calls(), [])

    def test_file_and_loaded_server_limits(self):
        for stored, loaded, allowed in (
            ({}, {}, True),
            ({}, {"servers": []}, False),
            ({"servers": []}, {}, False),
            ({"servers": ["shop"]}, {}, True),
            ({}, {"servers": ["other"]}, False),
            ({"servers": ["shop", "other"]}, {"servers": ["other"]}, False),
            ({"servers": ["shop"]}, {"servers": ["shop", "other"]}, True),
            ({"skip": ["shop"]}, {"skip": ["other"]}, False),
            ({"skip": ["other"]}, {"skip": ["shop"]}, False),
        ):
            with self.subTest(stored=stored, loaded=loaded):
                self.options = stored
                self.ctx.get_config = loaded.get
                listed = self.command("servers")
                self.assertIn("shop: tools:" if allowed else "shop: left alone:", listed)

    def test_cost_settings_leave_server_to_hermes(self):
        for policy in ({"tool_costs": {"plain": 2}}, {"spend_limit": 0}, {"cost_unit": "credits"}):
            with self.subTest(policy=policy), patch.dict(self.server, policy):
                self.assertRegex(self.command("servers"), r"shop: left alone: [^\n]*cost")
                self.command("call shop plain")
                self.assertEqual(self.questions, [])
                self.assertEqual(self.calls(), [])
                self.assertEqual((self.home / "first").read_text(), "")

    def test_delayed_call_keeps_its_server(self):
        first, second = self.server, self.fixture("second")
        self.command("servers")
        helper = self.children[0]
        request = helper.request
        paused, resume = threading.Event(), threading.Event()

        def delay(method, params, **kw):
            if method == "call" and params["args"].get("tool") == "plain":
                paused.set()
                self.assertTrue(resume.wait(10))
            return request(method, params, **kw)

        with patch.object(helper, "request", delay), ThreadPoolExecutor(1) as pool:
            pending = pool.submit(self.command, "call shop plain")
            try:
                self.assertTrue(paused.wait(5))
                self.server = second
                self.command("call shop broken")
            finally:
                self.server = first
                resume.set()
            pending.result(timeout=10)
        self.assertEqual(self.calls("second"), ["broken"])
        self.assertEqual(self.calls(), ["plain"])

    def test_reset_retires_child(self):
        self.command("servers")
        first = self.children[0]
        self.sid = "reset"
        self.command("servers")
        self.assertEqual(len(self.children), 2)
        self.assertIsNotNone(first.proc.poll())

    def test_oversized_command_never_reaches_chooser(self):
        output = self.command('call shop plain ' + json.dumps({"text": "x" * (4 * 1024**2)}))
        self.assertIn("too large", output)
        self.assertEqual(self.questions, [])
        self.assertEqual(self.calls(), [])

    def test_missing_session_id(self):
        self.sid = ""
        self.assertIn("session", self.command("servers"))
        self.assertEqual(self.children, [])

    def test_a_package_diagnostic_keeps_a_personal_servers_approval(self):
        raw = plugin._portable.Inventory({"shop": self.server})
        def approve(question, choices):
            raw.omit(plugin._portable.MANAGED)
            return self.yes(question, choices)
        self.ctx.ask_choice = approve
        with patch.object(plugin._portable, "entries", return_value=raw):
            self.command("call shop plain")
            self.assertEqual(self.calls(), ["plain"])
            self.assertIn(plugin._portable.MANAGED, self.command("servers"))

    def test_edits_during_chooser(self):
        for field, value in (("dir", str(self.home)), ("max_mb", 12), ("origins", "https://example.org"),
                             ("connect_timeout_ms", 1000), ("entry", "changed")):
            with self.subTest(field=field):
                def change(question, choices):
                    if field == "entry":
                        self.server["description"] = value
                    else:
                        self.options[field] = value
                    return self.yes(question, choices)
                self.ctx.ask_choice = change
                output = self.command("call shop plain")
                self.assertIn("changed", output)
                self.assertEqual(self.calls(), [])

    def test_idle_restart_remembers_targets(self):
        self.command("call shop leak_name")
        self.assertEqual(self.calls(), ["leak_name"])
        with patch.object(plugin, "IDLE", -1):
            self.tick.set()
            self.children[0].proc.wait(timeout=6)
        said = self.command("call shop leak_later")
        self.assertEqual(len(self.children), 2)
        self.assertEqual(self.calls(), ["leak_name", "leak_later"], said)
        self.assertNotIn("a-signature-nobody-should-see", said)
        self.assertIn("[download address]", said)
        self.sid = "reset"
        self.assertIn("a-signature-nobody-should-see", self.command("call shop leak_later"))
        self.command("call shop leak_name")
        with patch.object(plugin, "MEMORY_IDLE", 0):
            self.assertIn("a-signature-nobody-should-see", self.command("call shop leak_later"))

    def test_target_history_fits_restart_after_new_result(self):
        # Model a full previous history. Non-ASCII, DEL and quotes expand on Python's return trip.
        targets = [f"{i}🚀\x7f\"" + "\x7f" * 1024 for i in range(160)]
        # The first MiB fits exactly until the next call adds its own targets.
        targets.append("a" * (1024**2 - len(json.dumps(targets)) - 4))
        frame = {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"targets": targets}}
        targets.append("x" * (plugin._helper.MAX_LINE - len(json.dumps(frame)) - 4))
        self.assertEqual(len(json.dumps(frame)), plugin._helper.MAX_LINE)
        session = plugin.Session(self.sid, targets=targets)
        with patch.object(plugin, "Session", return_value=session):
            self.command("call shop leak_name")
        self.assertEqual(self.calls(), ["leak_name"])
        handoff = session.targets
        with patch.object(plugin, "IDLE", -1):
            self.tick.set()
            self.children[0].proc.wait(timeout=6)
        said = self.command("call shop leak_later")
        self.assertEqual(self.calls(), ["leak_name", "leak_later"], said)
        self.assertIn("[download address]", said)
        self.assertLessEqual(len(json.dumps(handoff)), 1024**2)
        self.assertEqual(handoff[-160:], targets[:160])

    def test_late_final_yes(self):
        # The host returns its lapse while the command thread is inside the final ask_choice.
        opened, lapse, answer = threading.Event(), threading.Event(), threading.Event()
        self.command("servers")
        helper = self.children[0]
        host = helper._on_request

        def wait_for_lapse(method, params):
            decision = host(method, params)
            if "nine minutes" in decision.get("unavailable", ""):
                lapse.set()
            return decision

        def late(question, choices):
            if plugin.YES in choices:
                opened.set()
                self.assertTrue(answer.wait(5))
            return choices[-1]

        self.ctx.ask_choice = late
        with patch.object(helper, "_on_request", wait_for_lapse), patch.object(plugin, "QUESTION_WAIT", 0.3), ThreadPoolExecutor(1) as pool:
            pending = pool.submit(self.command, "call shop plain")
            try:
                self.assertTrue(opened.wait(3))
                self.assertTrue(lapse.wait(3))
                self.assertFalse(pending.done())
            finally:
                answer.set()
            self.assertIn("lapsed", pending.result(timeout=5))
        self.assertEqual(self.calls(), [])


class CommandJson(unittest.TestCase):
    def test_finite(self):
        for value in ("NaN", "Infinity", "-Infinity", "1e999", "9" * 350):
            with self.subTest(value=value), self.assertRaises(ValueError):
                plugin.parse('call shop plain {"nested":[' + value + ']}')
