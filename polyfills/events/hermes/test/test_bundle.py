"""Bundled Events registration, consent, routing and lifetime."""
from itertools import permutations
import json
import os
from pathlib import Path
import sys
import tempfile
from threading import Event
from types import ModuleType, SimpleNamespace
import unittest
from unittest.mock import Mock, patch

from bundle_fixture import ROOT, MANIFEST, build, local_relay, native


class Handle:
    def __init__(self, release):
        self.dispose = release


class Context:
    def __init__(self, manager, owner):
        self._manager = manager
        self.plugin_id = owner + "/runtime"
        self.manifest = SimpleNamespace(name=owner, source="user", path=manager.home_path / "plugins" / self.plugin_id)
        self.settings = {}
        self.get_config = self.settings.get
        self.saved = {}
        self.state = SimpleNamespace(get=self.saved.get, set=self.saved.__setitem__,
                                     data_dir=manager.home_path / "plugin-data" / owner)
        self.tools, self.commands, self.hooks, self.unloads = {}, {}, {}, []
        self.ask_choice = Mock(return_value="Turn on")
        self.inject_message = Mock(return_value=True)
        self.has_plugin = lambda name: manager.full
        self._gateway_injection_allowed = lambda: self.settings.get("wake", True)

    def register_tool(self, name, handler, **kwargs):
        self.tools[name] = handler
        return Handle(lambda: self.tools.pop(name, None))

    def register_command(self, name, handler, **kwargs):
        self.commands[name] = handler
        return Handle(lambda: self.commands.pop(name, None))

    def register_hook(self, name, handler):
        hooks = self.hooks.setdefault(name, [])
        hooks.append(handler)
        return Handle(lambda: hooks.remove(handler))

    def on_unload(self, cb):
        self.unloads.append(cb)

    def unload(self):
        for cb in reversed(self.unloads):
            cb()


class Bundles(unittest.TestCase):
    def setUp(self):
        self.home = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
        self.manager = SimpleNamespace(home_path=self.home, full=False, has_tui_message_injector=True,
                                       has_gateway_message_injector=False, _cli_ref=None)
        self.enterContext(patch.dict("sys.modules", hermes_constants=SimpleNamespace(
            get_hermes_home=lambda: self.home)))
        self.enterContext(patch.dict(sys.modules, {"hermes_cli.config": SimpleNamespace(read_raw_config=dict)}))
        self.contexts = {}

    def owner(self, owner, version=None, settings=None, grant=True, saved_answer=None):
        root = self.home / "plugins" / owner
        base = build(root, owner, version=version)
        if settings is not None:
            (base / "bundle.json").write_text(json.dumps(settings))
        ctx = Context(self.manager, owner)
        ctx.settings["wake"] = grant
        if saved_answer is not None:
            ctx.state.set("mcp-events.bundle.enabled", saved_answer)
        mod = native(root, "test_events_" + owner.replace(".", "_dot_"))
        mod.register(ctx)
        ctx.member = self.manager._agentpolyfill_events_v1.members.get(owner)
        self.contexts[owner] = ctx
        self.addCleanup(ctx.unload)
        return ctx

    def assignments(self):
        return {owner: sorted(k for k in ctx.tools if k.endswith("list_watches"))
                for owner, ctx in self.contexts.items()}

    def test_manifest_loads_outside_default_folder(self):
        manifest = json.loads(MANIFEST.read_text())
        self.assertEqual(manifest["version"], json.loads((ROOT / "package.json").read_text())["version"])
        self.assertIn(f'version: "{manifest["version"]}"', (ROOT / "plugin/plugin.yaml").read_text())
        self.assertTrue(all((ROOT / f["from"]).is_file() for f in manifest["files"]))
        self.assertTrue({"README.md", "LICENSE", "THIRD_PARTY_LICENSES.txt"} <= {f["to"] for f in manifest["files"]})
        a = self.owner("alpha")
        self.assertEqual(len(a.tools), 6)
        self.assertEqual(set(a.commands), {"alpha-events"})

    def test_manifest_operations_preserve_owner_and_run_copied_helper(self):
        root = self.home / "plugins" / "alpha"
        runtime = root / "runtime"
        runtime.mkdir(parents=True)
        (runtime / "__init__.py").write_text("def register(ctx):\n    ctx.existing = True\n")
        (runtime / "plugin.yaml").write_text("name: alpha\nversion: '9.0'\n")
        folder = 'optional/kit "A"'
        base = build(root, "alpha", folder=folder)
        ctx = Context(self.manager, "alpha")
        owner = native(root, "manifest_only_alpha")
        owner.register(ctx)
        self.addCleanup(ctx.unload)
        self.assertTrue(ctx.existing)
        self.assertIn("version: '9.0'", (runtime / "plugin.yaml").read_text())
        bundle = sys.modules[owner.__name__ + "._events"]
        self.assertEqual(bundle.HERE, base)
        with patch.object(bundle._servers, "raw_config", return_value={}):
            result = json.loads(ctx.tools["ev_alpha_list_watches"]({}, session_id="manifest"))
        self.assertEqual(result["plugin"], "alpha")
        self.assertIn("result", result, result)

    def test_saved_yes_in_unattended_run_never_calls_helper(self):
        ctx = self.owner("alpha", settings={"ask": True})
        member = ctx.member
        with patch.object(member, "interactive", return_value=True), patch.object(member, "pick", return_value=True):
            ctx.commands["alpha-events"]("")
        service = member.group.services["alpha"]
        with patch.object(member, "interactive", return_value=False), patch.object(service, "call") as call:
            result = json.loads(ctx.tools["ev_alpha_list_watches"]({}, session_id="unattended"))
            self.assertIn("error", result)
            call.assert_not_called()

    def test_missing_owner_metadata_does_not_break_owner_registration(self):
        root = self.home / "plugins" / "alpha"
        build(root, "alpha")
        (root / "mcp/plugin.json").write_text("{}")
        ctx = Context(self.manager, "alpha")
        native(root, "missing_metadata_alpha").register(ctx)
        self.assertFalse(ctx.tools)
        reason = "Hermes could not confirm the Events copy for alpha from mcp/plugin.json, so open that plugin's mcp/plugin.json."
        self.assertEqual(ctx.commands["alpha-events"](""), reason)
        ctx.post_message = Mock(return_value=SimpleNamespace(ok=True, result={"delivered": True}))
        for _ in range(2):
            for hook in ctx.hooks["pre_llm_call"]:
                hook(user_message="Hello", session_id="chat")
        ctx.post_message.assert_called_once_with(reason)

    def test_unreadable_version_identifies_the_installed_file(self):
        root = self.home / "plugins/alpha"
        folder = build(root, "alpha")
        # The runtime imports its tools from words.json before joining the group.
        words = json.loads((folder / "dist/words.json").read_text())
        words["version"] = "unknown"
        (folder / "dist/words.json").write_text(json.dumps(words))
        ctx = Context(self.manager, "alpha")
        native(root, "version_alpha").register(ctx)
        self.assertFalse(ctx.tools)
        self.assertEqual(ctx.commands["alpha-events"](""), "Hermes could not read the Events version in "
                         "dist/words.json, so open that file in the installed copy.")

    def test_invalid_consent_settings_keep_the_picker_and_explain_the_file(self):
        ctx = self.owner("alpha", settings={"ask": 42})
        self.assertTrue(ctx.member.ask)
        self.assertFalse(ctx.member.combine)
        with patch.object(ctx.member, "interactive", return_value=False):
            self.assertIn("Hermes could not read the copy's consent and sharing settings in bundle.json, "
                          "so open that file.", ctx.commands["alpha-events"](""))

    def test_an_unreadable_saved_choice_gives_a_notice_and_settings_answer(self):
        ctx = self.owner("alpha")
        ctx.state.get = Mock(side_effect=RuntimeError("private contents"))
        ctx.post_message = Mock(return_value=SimpleNamespace(ok=True, result={"delivered": True}))
        ctx.member.turn(user_message="Hello")
        self.assertFalse(ctx.tools)
        reason = "Hermes could not access the saved Events choice in state.json for alpha, so open that plugin's state.json."
        ctx.post_message.assert_called_once_with(reason)
        self.assertIn(reason, ctx.commands["alpha-events"](""))

    def test_probe_and_absent_copy_preserve_publishers_tool(self):
        root = self.home / "plugins/alpha"
        runtime = root / "runtime"
        runtime.mkdir(parents=True)
        (runtime / "__init__.py").write_text("def register(ctx):\n    ctx.register_tool('deploy')\n")
        folder = build(root, "alpha")
        probe = SimpleNamespace(register_tool=Mock())
        native(root, "validation_alpha").register(probe)
        folder.rename(folder.with_name("removed"))
        with self.assertLogs("missing_copy_alpha", level="WARNING") as logs:
            native(root, "missing_copy_alpha").register(probe)
        self.assertEqual([r.getMessage() for r in logs.records], ["Events for alpha could not load (FileNotFoundError)."])
        self.assertEqual([c.args for c in probe.register_tool.call_args_list], [("deploy",), ("deploy",)])

    def test_broken_copy_logs_once_and_publisher_still_registers(self):
        for failure in ("import", "registration"):
            with self.subTest(failure=failure):
                root = self.home / "plugins" / failure
                runtime = root / "runtime"
                runtime.mkdir(parents=True)
                (runtime / "__init__.py").write_text("def register(ctx):\n    register = ctx.register_tool\n    register('deploy')\n")
                folder = build(root, failure)
                if failure == "import":
                    damaged = folder / "_servers.py"
                    original = damaged.read_bytes()
                    damaged.unlink()
                else:
                    damaged = folder / "__init__.py"
                    original = damaged.read_bytes()
                    with damaged.open("a") as entry:
                        entry.write("\ndef register_bundle(ctx):\n    raise RuntimeError('registration failed')\n")
                owner = native(root, "broken_" + failure)
                ctx = SimpleNamespace(register_tool=Mock())
                with self.assertLogs(owner.__name__, level="WARNING") as logs:
                    for _ in range(2):
                        owner.register(ctx)
                        prefix = owner.__name__ + "._events"
                        self.assertFalse(any(k == prefix or k.startswith(prefix + ".") for k in sys.modules))
                reason = "ImportError" if failure == "import" else "RuntimeError"
                self.assertEqual([r.getMessage() for r in logs.records], [f"Events for {failure} could not load ({reason})."])
                damaged.write_bytes(original)
                owner.register(ctx)
                self.assertIn(prefix, sys.modules)
                self.assertEqual([c.args for c in ctx.register_tool.call_args_list], [("deploy",)] * 3)

    def test_missing_grant_command_and_one_visible_notice_per_profile(self):
        for ask in (False, True):
            name = "deploy-watch" if ask else "weather"
            ctx = self.owner(name, settings={"ask": ask}, grant=False)
            self.assertFalse(ctx.tools)
            member = ctx.member
            message = (f"To allow Events for {name}, run `hermes config set plugins.entries.{name}/runtime.allow_gateway_injection true` "
                       f"in a terminal using this Hermes profile ({self.home}/config.yaml).")
            if ask:
                message += f" To choose now, type /{name}-events in Hermes."
            notices = Mock(return_value=True)
            module = sys.modules["test_events_" + name + "._events._choice"]
            with patch.object(module, "notice", notices, create=True), patch.object(member, "interactive", return_value=True):
                for session in ("one", "two"):
                    member.turn(user_message="Hello", is_first_turn=True, session_id=session)
                    self.assertFalse(ctx.tools)
                    self.assertEqual(ctx.commands[name + "-events"](""), message)
            notices.assert_called_once_with(ctx, f"/{name}-events shows the full command. {message}")
            ctx.unload()
            ctx = self.owner(name, settings={"ask": ask}, grant=False)
            module = sys.modules["test_events_" + name + "._events._choice"]
            with patch.object(module, "notice", notices, create=True), patch.object(ctx.member, "interactive", return_value=True):
                ctx.member.turn(user_message="Hello", is_first_turn=True, session_id="three")
            self.assertEqual(notices.call_count, 1)

    def test_permission_takes_effect_without_a_slash_command(self):
        for ask in (False, True):
            with self.subTest(ask=ask):
                ctx = self.owner("weather", settings={"ask": ask}, grant=False)
                self.assertFalse(ctx.tools)
                ctx.settings["wake"] = True
                with patch.object(ctx.member, "interactive", return_value=True), patch.object(ctx.member, "pick", return_value=True) as pick:
                    ctx.member.turn(user_message="Hello", session_id="one")
                if ask:
                    pick.assert_called_once_with(False)
                else:
                    pick.assert_not_called()
                self.assertIn("ev_weather_list_watches", ctx.tools)
                ctx.unload()

    def test_permission_command_preserves_literal_dots_in_plugin_names(self):
        ctx = self.owner("weather.uk", grant=False)
        self.assertIn(r"`hermes config set 'plugins.entries.weather\.uk/runtime.allow_gateway_injection' true`",
                      ctx.commands["weather.uk-events"](""))

    def test_undelivered_notice_is_retried_on_a_visible_surface(self):
        ctx = self.owner("alpha", grant=False)
        ctx.post_message = Mock(return_value=SimpleNamespace(ok=False))
        callback = Mock()
        agent = SimpleNamespace(notice_callback=None)
        host = SimpleNamespace(get_active_subagent_parent=lambda: agent)
        with patch.object(ctx.member, "interactive", side_effect=lambda kwargs, *, choosing=True: not choosing), \
                patch.dict(sys.modules, {"agent.subagent_lifecycle": host,
                                         "agent.credits_tracker": SimpleNamespace(AgentNotice=SimpleNamespace)}):
            ctx.member.turn(user_message="Hello")
            ctx.post_message.assert_called_once()
            agent.notice_callback = callback
            ctx.member.turn(user_message="Hello again")
            ctx.member.turn(user_message="And again")
            callback.assert_called_once()
            self.assertEqual(callback.call_args.args[0].text,
                             "/alpha-events shows the full command. " + ctx.commands["alpha-events"](""))

    def test_native_first_turn_picker_without_a_model_call(self):
        ctx = self.owner("alpha", settings={"ask": True})
        ask = Mock(return_value={"outcome": "submitted", "answers": {"q0": "Not now"}})
        host = SimpleNamespace(get_active_subagent_parent=lambda: SimpleNamespace(clarify_callback=ask))
        with patch.dict(sys.modules, {"agent.subagent_lifecycle": host}), patch.object(ctx.member, "interactive", return_value=True):
            turn, = ctx.hooks["pre_llm_call"]
            turn(user_message="Hello", session_id="one", is_first_turn=True)
            turn(user_message="Hello again", session_id="two", is_first_turn=True)
        ask.assert_called_once()
        question, = ask.call_args.args[0]
        self.assertEqual(question["question"], self.question("alpha"))
        self.assertEqual(question["choices"], ["Not now", "Turn on"])
        self.assertFalse(ctx.tools)

    @staticmethod
    def question(name):
        return (f"Turn on Events for {name}? {name}'s servers can then notify Hermes (for example when a job "
                f"finishes), and Hermes starts a turn in this session when they do. Change your answer with /{name}-events.")

    def test_default_on_copy_can_be_turned_off_and_back_on(self):
        ctx = self.owner("alpha")
        with patch.object(ctx.member, "interactive", return_value=True), patch.object(ctx.member, "pick", side_effect=[False, True]):
            command = ctx.commands["alpha-events"]
            self.assertEqual(command(""), "Events for alpha is off.")
            ctx.member.session(session_id="another")
            self.assertFalse(ctx.tools)
            self.assertEqual(command(""), "Events for alpha is on.")
            self.assertEqual(len(ctx.tools), 6)

    def test_combined_default_on_copy_honors_saved_off_without_asking(self):
        leader = self.owner("alpha")
        owner = self.owner("beta")
        command = owner.commands["beta-events"]
        service = leader.member.group.services["beta"]
        self.assertIs(service.leader, leader.member)
        with patch.object(owner.member, "interactive", return_value=True), patch.object(owner.member, "pick") as picker:
            owner.member.turn(user_message="Hello")
            picker.assert_not_called()
            owner.state.set("mcp-events.bundle.enabled", False)
            self.assertFalse(service.permitted())
            leader.member.session()
            self.assertEqual(set(leader.member.group.services), {"alpha"})
            owner.member.turn(user_message="Hi again")
            picker.assert_not_called()
            picker.return_value = True
            self.assertEqual(command(""), "Events for beta is on.")
            self.assertIs(leader.member.group.services["beta"].leader, leader.member)

    def test_default_on_copy_with_saved_off_at_startup(self):
        owner = self.owner("beta", version="9.0.0", saved_answer=False)
        self.assertFalse(owner.tools or owner.member.group.services)
        self.assertIn("beta-events", owner.commands)
        peer = self.owner("alpha")
        self.assertEqual(self.assignments(), {"alpha": ["ev_alpha_list_watches"], "beta": []})
        self.assertIs(peer.member.group.services["alpha"].leader, peer.member)

    def test_serving_copy_checks_saved_off_for_an_older_member(self):
        leader = self.owner("alpha")
        owner = self.owner("beta")
        service = leader.member.group.services["beta"]
        # Earlier copies checked only host availability in this method.
        with patch.object(owner.member, "available", return_value=True):
            owner.state.set("mcp-events.bundle.enabled", False)
            self.assertFalse(service.permitted())
            leader.member.session()
            self.assertNotIn("ev_beta_list_watches", leader.tools)

    def test_auto_picker_dismissal_or_timeout_leaves_only_slash_command(self):
        for name, reply in (("dismissed", {"outcome": "cancelled"}), ("timeout", {"outcome": "timed_out"})):
            with self.subTest(name=name):
                ctx = self.owner(name, settings={"ask": True})
                offer = ctx.tools[f"ev_{name}_choose"]
                ask = Mock(return_value=reply)
                host = SimpleNamespace(get_active_subagent_parent=lambda: SimpleNamespace(clarify_callback=ask))
                with patch.dict(sys.modules, {"agent.subagent_lifecycle": host}), patch.object(ctx.member, "interactive", return_value=True):
                    ctx.member.turn(user_message="Hello")
                    ctx.member.turn(user_message="Hello again")
                    offer({})
                ask.assert_called_once()
                self.assertIsNone(ctx.member.answer())
                self.assertFalse(ctx.tools)
                ctx.unload()
                ctx = self.owner(name, settings={"ask": True})
                with patch.object(ctx.member, "interactive", return_value=True), patch.object(ctx.member, "pick", return_value=True) as pick:
                    ctx.member.turn(user_message="New session")
                    pick.assert_not_called()
                    self.assertEqual(ctx.commands[name + "-events"](""), f"Events for {name} is on.")
                    pick.assert_called_once_with(True)

    def test_slash_command_rejects_arguments_without_opening_picker(self):
        ctx = self.owner("alpha")
        with patch.object(ctx.member, "interactive", return_value=True), patch.object(ctx.member, "pick") as pick:
            self.assertEqual(ctx.commands["alpha-events"]("on"), "/alpha-events takes no arguments. Type /alpha-events.")
            pick.assert_not_called()
        self.assertIsNone(ctx.member.answer())

    def test_slash_choice_requires_a_local_viewer_and_approval_prompts(self):
        ctx = self.owner("alpha")
        ctx.in_delegated_child = ctx.fork_origin = ctx.turn_origin = lambda: False
        ctx.session_viewers = lambda: []
        approvals = Mock()
        approvals._is_cron_approval_context.return_value = False
        approvals._is_single_query_approval_context.return_value = False
        servers = sys.modules["test_events_alpha._events._servers"]
        cases = [("tui", True, False), ("desktop", True, False), ("local", True, False),
                 ("telegram", True, False), ("local", False, False), ("tui", True, True)]
        for surface, viewer, bypass in cases:
            with self.subTest(surface=surface, viewer=viewer, bypass=bypass):
                ctx.session_surface = lambda: surface
                approvals.is_viewer_turn_with_approver.return_value = viewer
                with patch.dict(sys.modules, {"approval": SimpleNamespace(context=approvals),
                                              "gateway.session_context": SimpleNamespace(bound_session_env=lambda key: surface),
                                              "tui_gateway.server": None}), \
                        patch.object(servers, "approvals_bypassed", return_value=bypass), \
                        patch.object(ctx.member, "pick", return_value=True) as pick:
                    result = ctx.commands["alpha-events"]("")
                if surface in ("tui", "desktop", "local") and viewer and not bypass:
                    self.assertEqual(result, "Events for alpha is on.")
                    pick.assert_called_once_with(True)
                else:
                    self.assertEqual(result, "Run hermes --tui with Hermes set to ask before approving actions. Then type /alpha-events.")
                    pick.assert_not_called()

    def test_classic_cli_queue_cannot_route_to_the_asking_session(self):
        self.manager._cli_ref = object()
        ctx = self.owner("alpha", settings={"ask": True})
        with patch.object(ctx.member, "interactive", return_value=True), patch.object(ctx.member, "pick") as pick:
            choice = sys.modules["test_events_alpha._events._choice"]
            with patch.object(choice, "notice") as notice:
                for grant in (False, True):
                    ctx.settings["wake"] = grant
                    self.assertEqual(ctx.commands["alpha-events"](""), "Run hermes --tui with Hermes set to ask before approving actions. Then type /alpha-events.")
                    ctx.member.turn(user_message="Hello", is_first_turn=True)
                notice.assert_not_called()
            pick.assert_not_called()
        self.assertFalse(ctx.tools)

    def test_isolated_host_can_explain_permissions_without_tools(self):
        root = self.home / "plugins/alpha"
        build(root, "alpha")
        ctx = Context(self.manager, "alpha")
        del ctx._manager
        with patch.dict(os.environ, HERMES_PLUGIN_HOST_PROCESS="1"):
            native(root, "isolated_events_alpha").register(ctx)
            server_module = sys.modules["isolated_events_alpha._events._servers"]
            command = ctx.commands["alpha-events"]
            with patch.object(server_module, "raw_config", return_value={}):
                self.assertEqual(command(""), "To allow Events for alpha, run `hermes config set plugins.entries.alpha/runtime.allow_gateway_injection true` "
                                 f"in a terminal using this Hermes profile ({self.home}/config.yaml).")
            with patch.object(server_module, "raw_config", return_value={"plugins": {"entries": {
                    "alpha/runtime": {"allow_gateway_injection": True}}}}):
                self.assertEqual(command(""), "Events for alpha is unavailable in Hermes plugin-host isolation.")
            self.assertFalse(ctx.tools or ctx.hooks)

    def test_manifest_quotes_a_numeric_yaml_name(self):
        root = self.home / "plugins/123"
        build(root, "123")
        name, *_ = (root / "runtime/plugin.yaml").read_text().splitlines()
        self.assertEqual(json.loads(name.removeprefix("name: ")), "123")

    def test_settings(self):
        from plugin._bundled import settings
        file = self.home / "bundle.json"
        self.assertEqual(settings(self.home), (False, True))
        for value, expected in [({}, (False, True)), ({"ask": True}, (True, True)),
                                ({"combine": False}, (False, False)), ({"extra": 1}, (False, True)),
                                ({"ask": False, "combine": True}, (False, True))]:
            file.write_text(json.dumps(value))
            self.assertEqual(settings(self.home), expected)
        for value in ('{"extra":NaN}', "null", "true", "0", '""', "[]", "{", '{"ask":0}', '{"combine":null}',
                      '{"ask":"no"}', '{"combine":[]}', "{}" + " " * 65536):
            file.write_text(value)
            self.assertEqual(settings(self.home), (True, False), value[:42])
        file.write_bytes(b"{}" + b" " * 65534)
        self.assertEqual(settings(self.home), (False, True))
        with patch("os.open", side_effect=PermissionError):
            self.assertEqual(settings(self.home), (True, False))
        file.unlink()
        file.symlink_to(self.home / "missing")
        self.assertEqual(settings(self.home), (True, False))
        file.unlink()
        file.mkdir()
        self.assertEqual(settings(self.home), (True, False))

    def test_election_in_both_orders(self):
        for owners in (("alpha", "zulu"), ("alpha", "beta", "zulu")):
            for newer in (False, True):
                winner = "zulu" if newer else "alpha"
                for order in permutations(owners):
                    with self.subTest(order=order, winner=winner):
                        for name in order:
                            version = "0.10.0" if newer and name == winner else "0.9.1"
                            self.owner(name, version)
                        expected = {n: [] for n in owners}
                        expected[winner] = ["ev_" + n + "_list_watches" for n in owners]
                        self.assertEqual(self.assignments(), expected)
                        for ctx in self.contexts.values():
                            ctx.unload()
                        self.contexts.clear()

    def test_prerelease_order_and_all_portable_owner_names(self):
        owners = [("1board", "2.0.0-rc.2"), ("kit.lab", "2.0.0-rc.10"), ("kit-lab", "2.0.0+build")]
        for name, version in owners:
            self.owner(name, version)
        self.assertEqual([n for n, ctx in self.contexts.items() if ctx.tools], ["kit-lab"])
        self.assertEqual(len(self.contexts["kit-lab"].tools), 18)
        self.contexts["kit-lab"].unload()
        self.assertEqual(len(self.contexts["kit.lab"].tools), 12)
        long_owner = self.owner("x" * 64, "3.0.0")
        self.assertEqual(len(long_owner.tools), 18)
        self.assertTrue(all(len(n) <= 64 for n in long_owner.tools))

    def test_disposed_picker_cannot_change_preference(self):
        ctx = self.owner("alpha", settings={"ask": True})
        old = ctx.commands["alpha-events"]
        ctx.unload()
        with patch.object(ctx.member, "interactive", return_value=True), patch.object(ctx.member, "pick") as picker:
            old("")
            picker.assert_not_called()
        self.assertFalse(ctx.saved)

    def test_live_watch_moves_with_cursor_events_and_session_isolation(self):
        from e2e_test import emit, fixture_methods, fixture_server, wait_for
        self.enterContext(patch.dict(os.environ, MCP_EVENTS_MIN_POLL_MS="100"))
        beta = self.owner("beta")
        server, upstream = fixture_server(self.home, FIXTURE_TICKET_DELIVERY="poll", FIXTURE_POLL_MS="150")
        original = beta.member.group.services["beta"]
        self.enterContext(patch.object(beta.member, "servers", return_value=({"tickets": server}, {})))
        def prepare(ctx):
            module = sys.modules["test_events_" + ctx.manifest.name + "._events"]
            self.enterContext(patch.object(module._servers, "raw_config", return_value={}))
            self.enterContext(patch.object(module._servers, "approvals_bypassed", return_value=""))
        prepare(beta)
        args = {"server": "tickets", "event": "ticket.created"}
        hook, = beta.hooks["pre_tool_call"]
        self.assertEqual(hook(tool_name="ev_beta_watch_event", args=args, session_id="one")["action"], "approve")
        answer = beta.tools["ev_beta_watch_event"](args, session_id="one")
        self.assertIn("by poll", answer)
        wait_for(lambda: "events/poll" in fixture_methods(upstream), 8)
        emit(upstream, "ticket.created", {"title": "first receipt"})
        def history(ctx, key):
            return ctx.tools["ev_beta_recent_events"]({}, session_id=key)
        wait_for(lambda: "first receipt" in history(beta, "one"), 10)
        self.assertNotIn("first receipt", history(beta, "two"))
        lease = next(path for path in original._state().glob("watch-sessions/*/watches.json")
                     if json.loads(path.read_text())["watches"])
        cursor = lambda: json.loads(lease.read_text())["watches"][0]["cursor"]
        wait_for(lambda: cursor() == "line:1", 5, "saved cursor")
        # Load a higher priority copy while this session is idle.
        root = self.home / "plugins/alpha"
        build(root, "alpha")
        ctx = Context(self.manager, "alpha")
        mod = native(root, "test_events_alpha")
        # Configuration normally comes from Hermes. Both copies see the same profile.
        host = ModuleType("hermes_cli.config")
        host.read_raw_config = lambda: {}
        self.enterContext(patch.dict(sys.modules, {"hermes_cli.config": host}))
        mod.register(ctx)
        self.addCleanup(ctx.unload)
        self.assertFalse(beta.tools)
        self.assertTrue(original.retired)
        emit(upstream, "ticket.created", {"title": "after handoff"})
        wait_for(lambda: cursor() == "line:2", 12, "idle watch resuming on its new serving copy")
        self.assertIn("first receipt", history(ctx, "one"))
        self.assertIn("after handoff", history(ctx, "one"))
        self.assertNotIn("after handoff", history(ctx, "two"))

    def test_separate_unanswered_refused(self):
        a = self.owner("alpha")
        b = self.owner("beta", settings={"combine": False})
        c = self.owner("charlie", "5.0.0", {"ask": True})
        self.assertEqual(self.assignments(), {"alpha": ["ev_alpha_list_watches"], "beta": ["ev_beta_list_watches"],
                                              "charlie": []})
        with patch.object(c.member, "interactive", return_value=True), patch.object(c.member, "pick", return_value=False):
            c.commands["charlie-events"]("")
        self.assertEqual(self.assignments()["charlie"], [])
        self.assertEqual(len(a.tools), 6)
        self.assertEqual(len(b.tools), 6)

    def test_consent_answers_unattended_and_reversal(self):
        for name, reply in (("yes", True), ("no", False)):
            ctx = self.owner(name, settings={"ask": True, "combine": False})
            member = ctx.member
            offer = ctx.tools["ev_" + name + "_choose"]
            with patch.object(member, "interactive", return_value=False), patch.object(member, "pick") as picker:
                offer({})
                picker.assert_not_called()
                self.assertFalse(ctx.saved)
            with patch.object(member, "interactive", return_value=True), patch.object(member, "pick", return_value=reply) as picker:
                offer({})
                offer({})
                picker.assert_called_once()
            self.assertEqual(bool(ctx.tools), reply)
            with patch.object(member, "interactive", return_value=True), patch.object(member, "pick", return_value=not reply):
                ctx.commands[name + "-events"]("")
            self.assertEqual(bool(ctx.tools), not reply)

    def test_picker_text_order_and_dismissal(self):
        ctx = self.owner("alpha")
        with patch.dict("sys.modules", {"hermes_cli.plugin_choices": SimpleNamespace(asker_bound=lambda: True)}), \
                patch.object(ctx.member, "interactive", return_value=True):
            ctx.ask_choice.return_value = None
            for answer in (None, False, True):
                if answer is not None:
                    ctx.state.set("mcp-events.bundle.enabled", answer)
                ctx.commands["alpha-events"]("")
                self.assertIs(ctx.member.answer(), answer)
            question, choices = ctx.ask_choice.call_args.args
            self.assertEqual(question, self.question("alpha"))
            self.assertEqual(choices, ["Not now", "Turn on"])

    def test_owner_webhook_receivers_remain_distinct_after_election(self):
        b = self.owner("beta")
        a = self.owner("alpha")
        with patch.dict(os.environ, MCP_EVENTS_RECEIVER_PORT="8000",
                        MCP_EVENTS_RECEIVER_PORT__beta="8002",
                        MCP_EVENTS_PUBLIC_URL__beta="https://beta.example/callback"):
            servers = a.member.group.services
            self.assertEqual(servers["alpha"].helper_environment()["MCP_EVENTS_RECEIVER_PORT"], "8000")
            env = servers["beta"].helper_environment()
            self.assertIs(servers["beta"].ctx, b)
            self.assertEqual(env["MCP_EVENTS_RECEIVER_PORT"], "8002")
            self.assertEqual(env["MCP_EVENTS_PUBLIC_URL"], "https://beta.example/callback")

    def test_each_helper_uses_only_its_owners_plugin_relay(self):
        relay = "https://beta.example"
        beta = self.owner("beta", settings={"relays": [relay]})
        alpha = self.owner("alpha")
        services = alpha.member.group.services
        with patch.dict(os.environ, MCP_EVENTS_PLUGIN_RELAY_URL="https://inherited.example",
                        MCP_EVENTS_PLUGIN_RELAY_FOR="inherited"):
            self.assertIs(services["beta"].leader, alpha.member)
            self.assertIs(services["alpha"].leader, alpha.member)
            env = services["beta"].helper_environment()
            self.assertEqual(env["MCP_EVENTS_PLUGIN_RELAY_URL"], relay)
            self.assertEqual(env["MCP_EVENTS_PLUGIN_RELAY_FOR"], "beta")
            alpha_env = services["alpha"].helper_environment()
            self.assertNotIn("MCP_EVENTS_PLUGIN_RELAY_URL", alpha_env)
            self.assertNotIn("MCP_EVENTS_PLUGIN_RELAY_FOR", alpha_env)
            for invalid in ([], [relay, relay], relay, [None], [relay + "\n"], ["x" * 2049]):
                with self.subTest(relays=invalid):
                    (beta.member.folder / "bundle.json").write_text(json.dumps({"relays": invalid}))
                    invalid_env = services["beta"].helper_environment()
                    self.assertNotIn("MCP_EVENTS_PLUGIN_RELAY_URL", invalid_env)
                    self.assertNotIn("MCP_EVENTS_PLUGIN_RELAY_FOR", invalid_env)

    def test_bundled_webhook_watch_names_the_publishers_relay(self):
        from e2e_test import emit, fixture_server, wait_for

        self.enterContext(patch.dict(os.environ, {"HOME": str(self.home), "PATH": os.environ["PATH"]}, clear=True))
        relay = self.enterContext(local_relay(self.home / "relay"))
        beta = self.owner("beta", settings={"relays": [relay]})
        alpha = self.owner("alpha")
        service = alpha.member.group.services["beta"]
        server, upstream = fixture_server(self.home, FIXTURE_ALLOW_HTTP="1")
        self.enterContext(patch.object(beta.member, "servers", return_value=({"beta-board": server}, {})))
        module = sys.modules["test_events_alpha._events"]
        self.enterContext(patch.object(module._servers, "approvals_bypassed", return_value=""))
        # Only this test helper may accept the Workers harness's loopback HTTP origin.
        self.enterContext(patch.object(service, "helper_environment",
                                       return_value={**service.helper_environment(), "MCP_EVENTS_DEV": "1"}))

        def watch(event):
            args = {"server": "beta-board", "event": event}
            decisions = [hook(tool_name="ev_beta_watch_event", args=args, session_id="one")
                         for hook in alpha.hooks["pre_tool_call"]]
            self.assertEqual([d["action"] for d in decisions if d], ["approve"])
            answer = json.loads(alpha.tools["ev_beta_watch_event"](args, session_id="one"))
            self.assertIn("result", answer)
            return answer["result"]

        answer = watch("deploy.finished")
        self.assertIn("by webhook, through the relay the beta plugin set up", answer)
        self.assertIn("Whoever runs that relay for beta can read", answer)
        emit(upstream, "deploy.finished", {"service": "relay receipt"})
        wait_for(lambda: "relay receipt" in alpha.tools["ev_beta_recent_events"]({}, session_id="one"),
                 10, "the relayed deploy")
        self.assertIn("by push", watch("ticket.created"))

    def test_concurrent_sessions_open_one_picker(self):
        import threading
        ctx = self.owner("alpha", settings={"ask": True})
        offer = ctx.tools["ev_alpha_choose"]
        started, release = threading.Event(), threading.Event()
        def choose(slash):
            started.set()
            release.wait(3)
            return False
        with patch.object(ctx.member, "interactive", return_value=True), patch.object(ctx.member, "pick", side_effect=choose) as picker:
            first = threading.Thread(target=offer, args=({},), kwargs={"session_id": "one"})
            first.start()
            try:
                self.assertTrue(started.wait(3))
                self.assertIn("already open", offer({}, session_id="two"))
            finally:
                release.set()
                first.join(4)
            self.assertFalse(first.is_alive())
            offer({}, session_id="two")
            picker.assert_called_once()

    def test_full_and_switch_disable_every_copy(self):
        a = self.owner("alpha", settings={"ask": True})
        self.manager.full = True
        self.owner("beta")
        a.member.group.refresh()
        self.assertFalse(any(c.tools for c in self.contexts.values()))
        self.assertIn("mcp-events", a.commands["alpha-events"](""))
        self.assertFalse(a.saved)
        self.manager.full = False
        with patch.dict(os.environ, MCP_EVENTS_OFF="1"):
            self.owner("charlie")
            a.member.group.refresh()
            self.assertFalse(any(c.tools for c in self.contexts.values()))
            self.assertIn("MCP_EVENTS_OFF", self.contexts["charlie"].commands["charlie-events"](""))

    def test_copy_loaded_under_full_plugin_serves_next_session_after_unload(self):
        from plugin._bundled import full_loaded
        full = Context(self.manager, "mcp-events")
        full_loaded(full)
        self.manager.full = True
        alpha = self.owner("alpha")
        beta = self.owner("beta", settings={"ask": True})

        def open_session(key):
            for ctx in (alpha, beta):
                for hook in ctx.hooks.get("on_session_open", []):
                    hook(session_id=key)

        open_session("first")
        self.assertFalse(alpha.tools or beta.tools)
        self.assertIn("beta-events", beta.commands)
        self.assertFalse(self.manager._agentpolyfill_events_v1.services)
        full.unload()
        self.manager.full = False
        open_session("second")
        self.assertIn("ev_alpha_list_watches", alpha.tools)
        self.assertEqual(set(beta.tools), {"ev_beta_choose"})
        self.assertEqual(set(beta.commands), {"beta-events"})

    def test_a_helper_that_ended_starts_again_at_the_next_session(self):
        a = self.owner("alpha")
        service = a.member.group.services["alpha"]
        service.helper = SimpleNamespace(closed=True)
        started = Event()
        with patch.object(service, "has_saved_watches", return_value=True), patch.object(service, "ensure", started.set):
            for hook in a.hooks["on_session_open"]:
                hook(session_id="one")
            self.assertTrue(started.wait(2))
        service.helper = None

    def test_declaring_context_and_wake_grant(self):
        b = self.owner("beta")
        a = self.owner("alpha")
        svc = a.member.group.services["beta"]
        self.assertIs(svc.ctx, b)
        self.assertIn("beta", str(svc._state()))
        self.assertNotIn("alpha", str(svc._state()))
        with patch.object(b.member, "servers", return_value=({"board": {"url": "https://example.org"}}, {})), \
                patch.object(a.member, "servers", side_effect=AssertionError("peer inventory used")):
            self.assertEqual(set(svc.wanted()[0]), {"board"})
            for key in ("one", "two"):
                text = sys.modules["test_events_beta._events"].WORDS["wakeHeader"] + "\n[mcp-events] event e1"
                self.assertTrue(svc._on_request("wake", {"session": key, "text": text})["ok"])
            self.assertEqual([c.kwargs["session_key"] for c in b.inject_message.call_args_list], ["one", "two"])
            self.assertEqual(b.inject_message.call_args.args[0], "[mcp-events] Automatic Events notification from beta. Read event IDs with ev_beta_get_event.\n[mcp-events] event e1")
        a.inject_message.assert_not_called()
        b.settings["wake"] = False
        a.member.group.refresh()
        self.assertNotIn("ev_beta_watch_event", a.tools)

    def test_state_and_old_handlers_after_handoff(self):
        b = self.owner("beta")
        old = b.tools["ev_beta_get_event"]
        svc = b.member.group.services["beta"]
        state = svc._state()
        state.mkdir(parents=True)
        (state / "cursor").write_text("37")
        a = self.owner("alpha")
        self.assertFalse(b.tools)
        current = a.member.group.services["beta"]
        self.assertEqual((current._state() / "cursor").read_text(), "37")
        self.assertIsNot(svc, current)
        self.assertIn("error", json.loads(old({"id": "e1"}, session_id="one")))
        self.assertIsNone(svc.helper)

    def test_keyed_wake_route_required_before_service(self):
        self.manager.has_tui_message_injector = False
        a = self.owner("alpha")
        self.assertFalse(a.tools)
        self.manager.has_gateway_message_injector = True
        a.member.session(session_id="one")
        self.assertEqual(len(a.tools), 6)
        old = a.tools["ev_alpha_list_watches"]
        self.manager.has_gateway_message_injector = False
        self.assertIn("error", json.loads(old({}, session_id="one")))
        a.member.session(session_id="one")
        self.assertFalse(a.tools)

    def test_owner_and_full_settings_intersect_with_legacy_grants(self):
        a = self.owner("alpha")
        module = sys.modules["test_events_alpha._events"]
        table = {key: {"url": "https://example.org/" + key} for key in ("one", "two", "three", "four")}
        config = {"plugins": {"entries": {
            "mcp-events": {"config": {"servers": ["one", "two", "three"]}, "settings": {"skip": ["two"]}},
            "alpha/runtime": {"settings": {"servers": ["one", "two", "four"]}}}}}
        with patch.object(module._portable, "entries", return_value=table):
            self.assertEqual(set(a.member.servers(config)[0]), {"one"})
            a.settings["skip"] = ["one"]
            self.assertEqual(a.member.servers(config)[0], {})

    def test_unreadable_grants_withdraw_a_live_server(self):
        a = self.owner("alpha")
        runtime = a.member.group.services["alpha"]
        with patch.object(a.member, "servers", side_effect=ValueError("malformed settings")):
            servers, skipped = runtime.wanted()
            self.assertFalse(servers)
            self.assertIn("Hermes could not read the package server grants in the profile config.yaml, so run hermes config check.", skipped.values())

    def test_scope_excludes_personal_even_when_inventory_is_unavailable(self):
        from plugin import _portable
        config = {"mcp_servers": {"mine": {"url": "https://example.org"}}}
        self.assertEqual(_portable.entries("mcp-events", config, owner=("a/mcp", self.home, "a")), {})
