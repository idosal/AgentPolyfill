"""Exercise the installed owner commands, including the real bundled Node helper."""
from importlib import import_module, util
import json
import os
from pathlib import Path
import re
import sys
import tempfile
import time
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from tasks_fixture import EVENT_TEST, ROOT, SCHEMAS, TOOL_NAMES, install


def importable(name):
    try:
        return util.find_spec(name) is not None
    except ModuleNotFoundError:
        return False


# The model tests answer through Hermes's own form code, so they run where Hermes is installed.
HERMES_FORMS = importable("tools.mcp.elicitation_form") or importable("tools.mcp_elicitation_form")

sys.path.insert(0, str(EVENT_TEST))
from bundle_fixture import native
from test_bundle import Context



class BundledTasks(unittest.TestCase):
    def setUp(self):
        self.home = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
        self.manager = SimpleNamespace(home_path=self.home, full=False, has_tui_message_injector=True,
                                       has_gateway_message_injector=False, _cli_ref=None)
        self.enterContext(patch.dict(sys.modules, hermes_constants=SimpleNamespace(get_hermes_home=lambda: self.home)))
        self.enterContext(patch.dict(sys.modules, {"gateway.session_context": SimpleNamespace(get_session_env=lambda *_: "")}))
        self.profile = {"plugins": {"entries": {}}}

    def owner(self, name, *, saved=None, **opts):
        root = install(self.home, name, **opts)
        ctx = Context(self.manager, name)
        if saved is not None:
            ctx.saved["mcp-tasks.bundle.enabled"] = saved
        mod = native(root, "fixture_tasks_" + name.replace(".", "_"))
        mod.register(ctx)
        self.addCleanup(ctx.unload)
        group = self.manager._agentpolyfill_tasks_v1
        member = group.members[name]
        module = sys.modules[member.__class__.__module__]
        self.enterContext(patch.object(module._servers, "raw_config", return_value=self.profile))
        ctx.member, ctx.module = member, module
        return ctx

    def service(self, ctx):
        return ctx.member.group.services[ctx.member].tasks

    def command(self, ctx, text, session="chat"):
        return ctx.commands[ctx.member.command_name](text, session_id=session)

    def jobs(self, ctx, name="jobs"):
        mcp = ctx.member.root / "mcp"
        table = {name: {"command": "node", "args": [str(mcp / "jobs.mjs")],
                        "env": {"FIXTURE_LOG": str(mcp / "requests")}}}
        self.enterContext(patch.object(ctx.member, "servers", return_value=(table, {})))

    def test_the_server_listing_and_choice_explain_an_unreadable_managed_file(self):
        ctx = self.owner("alpha")
        portable = import_module(ctx.module.__package__ + "._portable")
        inventory = portable.Inventory({}).omit(portable.MANAGED)
        self.enterContext(patch.object(portable, "entries", return_value=inventory))
        self.assertIn(portable.MANAGED, self.command(ctx, "servers"))
        with patch.object(ctx.member, "interactive", return_value=False):
            self.assertIn(portable.MANAGED, ctx.commands[ctx.member.command_name](""))

    def test_manifest_and_reserved_command(self):
        ctx = self.owner("mcp")
        family = ctx.member.family
        manifest = json.loads((ROOT / "bundle-manifest.json").read_text())
        self.assertEqual(manifest["entry"]["runtime/__init__.py"]["pythonRegister"], family.python_register())
        self.assertEqual(family.marker_name, "mcp-tasks-hermes")
        self.assertEqual(manifest["version"], json.loads((ctx.member.folder / family.version_marker).read_text())["version"])
        self.assertEqual(set(ctx.commands), {"mcp--tasks"})
        self.assertEqual(set(ctx.tools), {"tk_mcp_" + name for name in TOOL_NAMES})

    def exercise_model(self, tools, log):
        self.assertEqual(set(tools), TOOL_NAMES)
        try:
            from tools.mcp.elicitation_form import bound_form_asker
        except ImportError:
            from tools.mcp_elicitation_form import bound_form_asker

        def calls(method):
            return [r["params"] for line in log.read_text().splitlines()
                    if (r := json.loads(line))["method"] == method] if log.exists() else []

        value = "start of argument " + "x" * 1300 + " end of argument"
        args = {"server": "jobs", "tool": "ask", "arguments": {"text": value}}

        def start():
            return tools["start_task"](args, session_id="chat")

        review = []

        def reply(questions):
            question, = questions
            page = question["question"].split("```")[1]
            review.append(page.replace("\n", ""))
            if question["choices"] == ["Decline", "Show the rest"]:
                decision_here = "Show the rest"
            else:
                self.assertEqual(question["choices"], ["Decline", "Approve"])
                complete = "".join(review)
                self.assertIn('MCP server "jobs"', complete)
                self.assertIn("Tool: ask", complete)
                self.assertIn(json.dumps(value), complete)
                self.assertGreater(len(review), 1)
                review.clear()
                decision_here = decision
            return {"outcome": "submitted", "answers": {question["qid"]: decision_here}}

        with bound_form_asker(None):
            self.assertIn("no user question surface", start())
            self.assertFalse(log.exists(), "a background call launched the fixture")
            self.assertIn("jobs", tools["list_task_servers"]({}, session_id="chat"))

        with bound_form_asker(lambda qs: {"outcome": "submitted", "answers": {qs[0]["qid"]: "Approve"}}):
            self.assertIn("not to start", start())
        self.assertEqual(calls("tools/call"), [])
        with bound_form_asker(reply):
            decision = "Decline"
            self.assertIn("not to start", start())
            self.assertEqual(calls("tools/call"), [])
            decision = "Approve"
            started = start()
        self.assertEqual([(c["name"], c["arguments"]) for c in calls("tools/call")], [("ask", args["arguments"])])
        task = {"task": re.search(r"Started task (t-[0-9a-f]{6})", started)[1]}
        for _ in range(50):
            if "input_required" in tools["get_task"](task, session_id="chat"):
                break
            time.sleep(.1)

        def answer():
            return tools["provide_task_input"](task, session_id="chat")

        with bound_form_asker(None):
            self.assertIn("no user question surface", answer())
        with bound_form_asker(None):
            self.assertIn("no user question surface", tools["cancel_task"](task, session_id="chat"))
        with bound_form_asker(lambda qs: {"outcome": "submitted", "answers": {qs[0]["qid"]: "Decline"}}):
            self.assertIn("No cancellation", tools["cancel_task"](task, session_id="chat"))
        self.assertEqual(calls("tasks/cancel"), [])
        for outcome in ("declined", "cancelled", "timed_out"):
            with bound_form_asker(lambda qs: {"outcome": outcome, "answers": {qs[0]["qid"]: "unsent"}}):
                self.assertIn("Nothing was sent", answer())
            self.assertEqual(calls("tasks/update"), [])
        for empty in ({}, {"task": ""}):
            with bound_form_asker(lambda qs: {"outcome": "submitted", "answers": empty}):
                self.assertIn("Nothing was sent", answer())
            self.assertEqual(calls("tasks/update"), [])

        def enter_name(questions):
            question, = questions
            self.assertIn("What is your name?", question["question"])
            self.assertIn(task["task"], question["question"])
            self.assertIsNone(question["choices"])
            return {"outcome": "submitted", "answers": {question["qid"]: "Rowan"}}
        with bound_form_asker(enter_name):
            self.assertIn("Sent 1", answer())
            answer()
        self.assertEqual([r["inputResponses"] for r in calls("tasks/update")],
                         [{"k1": {"action": "accept", "content": {"name": "Rowan"}}}])

    def test_a_text_question_says_which_format_it_takes(self):
        module = self.owner("alpha").module
        asked = []

        def form(questions):
            asked.append(questions[0]["question"])
            return {"outcome": "submitted", "answers": {"task": "2026-03-31"}}

        question = {"kind": "input", "message": "When?", "schema": {}, "textField": "when"}
        for more in ({}, {"textFormat": "a date, as 2026-03-31"}):
            reply = module.task_decision({**question, **more}, {"task": "t-000000"}, None, "tk", None, form)
            self.assertEqual(reply, {"action": "accept", "content": {"when": "2026-03-31"}})
        self.assertNotIn("has to be", asked[0])
        self.assertIn("It has to be a date, as 2026-03-31.", asked[1].replace("\n", ""))

    @unittest.skipUnless(HERMES_FORMS, "requires Hermes")
    def test_bundled_model_calls_and_consent(self):
        ctx = self.owner("alpha")
        self.jobs(ctx)
        self.exercise_model({n.removeprefix("tk_alpha_"): fn for n, fn in ctx.tools.items()},
                            ctx.member.root / "mcp/requests")
        ctx.ask_choice.assert_not_called()

    @unittest.skipUnless(HERMES_FORMS, "requires Hermes")
    def test_full_model_calls_and_consent(self):
        sys.path.insert(0, str(ROOT))
        self.addCleanup(sys.path.remove, str(ROOT))
        import plugin
        log = self.home / "requests"
        table = {"jobs": {"command": "node", "args": [str(ROOT.parent / "codex/test/fixture-tasks-server.mjs")],
                          "env": {"FIXTURE_LOG": str(log)}}}
        self.enterContext(patch.object(plugin._portable, "read_servers", return_value=(table, {})))
        self.enterContext(patch.object(plugin._portable, "profile_config", return_value={}))
        sys.modules["gateway.session_context"].get_session_env = lambda *_: "chat"
        ctx = Context(self.manager, "mcp-tasks")
        plugin.register(ctx)
        self.addCleanup(ctx.unload)
        self.exercise_model(ctx.tools, log)
        ctx.ask_choice.assert_not_called()

    def test_election_by_version_then_name_and_private_copy(self):
        beta = self.owner("beta", version="9.0.0")
        alpha = self.owner("alpha", version="9.0.0")
        gamma = self.owner("gamma", version="10.0.0")
        solo = self.owner("solo", settings={"combine": False})
        self.assertEqual(set(solo.member.group.services), {gamma.member, solo.member})
        self.assertEqual(self.service(solo).base, self.home / "bundled-tasks/solo")
        self.assertIn("/gamma-tasks", self.command(alpha, "servers"))
        gamma.member.leave()
        self.assertIn("/alpha-tasks", self.command(beta, "servers"))
        self.assertEqual(set(self.service(alpha).publication.members), {alpha.member, beta.member})
        self.assertEqual(self.service(solo).publication.members, (solo.member,))

    def test_ask_default_saved_off_and_one_local_question(self):
        default = self.owner("default")
        saved = self.owner("saved", saved=False)
        optional = self.owner("optional", settings={"ask": True})
        self.assertEqual(self.service(default).publication.members, (default.member,))
        default.ask_choice.assert_not_called()
        self.assertFalse(optional.tools)
        with patch.object(optional.member, "interactive", return_value=False), patch.object(optional.member, "pick") as pick:
            optional.member.turn()
            self.assertIn("turn on Tasks", self.command(optional, "list"))
            pick.assert_not_called()
        with patch.object(optional.member, "interactive", return_value=True), patch.object(
                optional.member, "pick", side_effect=[False, True]) as pick:
            optional.member.turn()
            optional.member.turn()
            self.assertEqual(pick.call_count, 1)
            self.assertFalse(optional.saved["mcp-tasks.bundle.enabled"])
            self.assertEqual(self.command(optional, ""), "Tasks for optional is on.")
            self.assertIn(optional.member, self.service(default).publication.members)
        self.assertNotIn(saved.member, self.service(default).publication.members)
        with patch.object(default.member, "interactive", return_value=True), patch.object(default.member, "pick", return_value=False):
            self.assertEqual(self.command(default, ""), "Tasks for default is off.")
        self.assertEqual(self.service(optional).publication.members, (optional.member,))

    def test_full_and_global_switch_disable_work_at_call_time(self):
        self.manager.full = True
        alpha = self.owner("alpha")
        self.assertIn("mcp-tasks plugin", self.command(alpha, "list"))
        self.assertFalse(alpha.member.group.services)
        self.manager.full = False
        alpha.member.group.refresh()
        service = self.service(alpha)
        with patch.dict(os.environ, MCP_TASKS_OFF="1"):
            self.assertIn("off everywhere", self.command(alpha, "list"))
            self.assertTrue(service.stopped.is_set())
        alpha.member.group.refresh()
        self.manager.full = True
        self.assertIn("mcp-tasks plugin", self.command(alpha, "list"))
        self.assertFalse(alpha.member.group.services)

    def test_scoped_inventories_skip_tool_filters_and_combine_repeated_names(self):
        a = self.owner("alpha", events=True)
        b = self.owner("beta")
        self.profile["mcp_servers"] = {"personal": {"url": "http://127.0.0.1:9"}}
        self.profile["plugins"]["entries"]["mcp-tasks"] = {"settings": {"skip": ["ignored"]}}
        for ctx in (a, b):
            def entries(full, cfg, *, owner, member=ctx.member):
                self.assertEqual(full, "mcp-tasks")
                self.assertEqual(owner, (member.key, member.root / "mcp", member.name))
                mcp = member.root / "mcp"
                job = {"command": "node", "args": [str(mcp / "jobs.mjs")]}
                return {"jobs": job, "ignored": job, "filtered": {**job, "tools": ["ask"]}}
            portable = import_module("._portable", ctx.module.__name__)
            self.enterContext(patch.object(portable, "entries", side_effect=entries))
            self.enterContext(patch.object(ctx.module._servers, "_stdio_refusal", return_value=None))
        listed = self.command(a, "servers")
        for owner in ("alpha", "beta"):
            self.assertIn(owner + "/jobs: offers Tasks", listed)
            self.assertIn(owner + "/filtered: left alone", listed)
            self.assertIn(owner + "/ignored: left alone", listed)
        self.assertNotIn("personal", listed)
        self.assertEqual({n for n in a.tools if n.startswith("tk_")}, {"tk_alpha_" + n for n in TOOL_NAMES})
        self.assertIn("alpha-events", a.commands)
        self.assertIn("ev_alpha_get_event", a.tools)

    def test_handle_survives_handoff_and_private_and_other_sessions_cannot_read_it(self):
        alpha = self.owner("alpha")
        self.jobs(alpha)
        alpha.ask_choice.return_value = "Decline"
        self.assertIn("not to start", self.command(alpha, 'start jobs slow {"text":"saved"}'))
        log = alpha.member.root / "mcp/requests"
        self.assertNotIn("tools/call", log.read_text())
        alpha.ask_choice.return_value = "Approve"
        started = self.command(alpha, 'start jobs slow {"text":"saved"}')
        self.assertIn("/alpha-tasks get", started)
        self.assertIn("alpha/runtime.allow_gateway_injection", started)
        task = re.search(r"t-[0-9a-f]{6}", started)[0]
        for _ in range(40):
            if "done: saved" in self.command(alpha, "result " + task):
                break
            time.sleep(.1)
        else:
            self.fail("The task did not finish through polling.")
        alpha.inject_message.assert_not_called()
        beta = self.owner("beta", version="1.0.0")
        self.jobs(beta, "beta-jobs")
        self.assertIn("done: saved", self.command(beta, "result " + task))
        self.assertNotIn(task, self.command(beta, "list", "another-session"))
        solo = self.owner("solo", settings={"combine": False})
        self.jobs(solo, "solo-jobs")
        self.assertNotIn(task, self.command(solo, "list"))
        self.assertFalse((self.home / "mcp-tasks").exists())

    def test_wake_uses_the_elected_plugin_grant_and_originating_session(self):
        alpha = self.owner("alpha")
        self.jobs(alpha)
        self.profile["plugins"]["entries"] = {"mcp-tasks": {"allow_gateway_injection": True}}
        self.assertFalse(self.service(alpha).wake_allowed())
        self.profile["plugins"]["entries"]["alpha/runtime"] = {"allow_gateway_injection": True}
        alpha.ask_choice.return_value = "Approve"
        self.assertIn("Started task", self.command(alpha, "start jobs ask {}", "session-A"))
        for _ in range(50):
            if alpha.inject_message.called:
                break
            time.sleep(.1)
        text, = alpha.inject_message.call_args.args
        self.assertIn("[alpha-tasks]", text)
        self.assertIn("/alpha-tasks input", text)
        self.assertEqual(alpha.inject_message.call_args.kwargs, {"role": "user", "session_key": "session-A"})

    def test_a_notice_waits_for_the_turn_to_end(self):
        alpha = self.owner("alpha")
        self.jobs(alpha)
        self.profile["plugins"]["entries"] = {"alpha/runtime": {"allow_gateway_injection": True}}
        alpha.ask_choice.return_value = "Approve"

        def hook(name, **turn):
            for handler in list(alpha.hooks[name]):
                handler(**turn)

        def settled(task):
            for _ in range(200):
                if "waiting for input" in self.command(alpha, "get " + task):
                    return
                time.sleep(.05)
            self.fail("The task did not ask its question: " + self.command(alpha, "get " + task))

        # The helper starts during this turn and is told of it.
        hook("pre_llm_call", session_id="chat", turn_id="turn-1")
        task = re.search(r"t-[0-9a-f]{6}", self.command(alpha, "start jobs ask {}"))[0]
        settled(task)
        hook("on_session_end", session_id="chat", turn_id="subagent-turn")
        time.sleep(1.5)
        alpha.inject_message.assert_not_called()
        hook("on_session_end", session_id="chat", turn_id="turn-1")
        for _ in range(60):
            if alpha.inject_message.called:
                break
            time.sleep(.05)
        self.assertIn(task, alpha.inject_message.call_args.args[0])
        # A running helper is told of the next one, and a subagent's turn is not the session's.
        alpha.inject_message.reset_mock()
        hook("pre_llm_call", session_id="chat", turn_id="turn-2")
        hook("pre_llm_call", session_id="chat", turn_id="subagent-turn", parent_session_id="chat")
        self.assertTrue(self.service(alpha).turns.busy("chat"))
        hook("on_session_end", session_id="chat", turn_id="turn-2")
        self.assertFalse(self.service(alpha).turns.busy("chat"))

    def test_a_result_the_chat_has_read_needs_no_wake(self):
        alpha = self.owner("alpha")
        self.jobs(alpha)
        self.profile["plugins"]["entries"] = {"alpha/runtime": {"allow_gateway_injection": True}}
        alpha.ask_choice.return_value = "Approve"
        started = self.command(alpha, 'start jobs slow {"text":"saved"}')
        task = re.search(r"t-[0-9a-f]{6}", started)[0]
        for _ in range(100):
            if "done: saved" in self.command(alpha, "result " + task):
                break
            time.sleep(.05)
        else:
            self.fail("The task did not finish through polling.")
        time.sleep(1.5)
        alpha.inject_message.assert_not_called()

    def test_a_command_names_the_chat_when_a_server_asks_before_creating_the_task(self):
        alpha = self.owner("alpha")
        self.jobs(alpha)
        alpha.member.servers()[0]["jobs"]["env"]["FIXTURE_PREFLIGHT"] = "two"
        alpha.ask_choice.return_value = "Approve"
        answer = self.command(alpha, "start jobs slow {}")
        self.assertIn("/alpha-tasks start can't show this question; ask for the task in the chat instead", answer)
        self.assertEqual(alpha.ask_choice.call_count, 1)
        requests = (alpha.member.root / "mcp/requests").read_text()
        self.assertEqual(requests.count('"tools/call"'), 1)

    def test_revocation_while_approval_is_open_prevents_the_start(self):
        alpha = self.owner("alpha")
        self.jobs(alpha)
        def revoke(message, choices):
            self.assertEqual(choices, ["Decline", "Approve"])
            self.assertIn("alpha-tasks", message)
            alpha.saved["mcp-tasks.bundle.enabled"] = False
            return "Approve"
        alpha.ask_choice.side_effect = revoke
        self.command(alpha, "start jobs slow {}")
        self.assertNotIn("tools/call", (alpha.member.root / "mcp/requests").read_text())


class HostInventory(unittest.TestCase):
    @unittest.skipUnless(util.find_spec("hermes_cli"), "requires Hermes")
    def test_events_and_tasks_see_only_their_publishers_registered_server(self):
        from hermes_cli.plugins import get_plugin_manager
        from hermes_constants import reset_hermes_home_override, set_hermes_home_override
        from portable_fixture import install as portable

        home = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
        token = set_hermes_home_override(home)
        self.addCleanup(reset_hermes_home_override, token)
        root = install(home, "alpha", events=True)
        decoy = {"type": "streamable-http", "url": "http://127.0.0.1:9/mcp"}
        for family in ("tasks", "events"):
            (root / "mcp/lib" / family / "mcp.json").write_text(json.dumps({
                "$schema": SCHEMAS + "mcp.schema.json", "mcpServers": {family + "-decoy": decoy}}))
        portable(home, "other", {"other-jobs": decoy})
        profile = {"plugins": {"enabled": ["alpha", "other"]}, "mcp_servers": {"personal-jobs": decoy}}
        (home / "config.yaml").write_text(json.dumps(profile))
        manager = get_plugin_manager()
        manager.discover_and_load()
        for group in (manager._agentpolyfill_tasks_v1, manager._agentpolyfill_events_v1):
            member = group.members["alpha"]
            self.addCleanup(member.leave)
            self.assertEqual(set(member.servers(profile)[0]), {"alpha-jobs"})


if __name__ == "__main__":
    unittest.main()
