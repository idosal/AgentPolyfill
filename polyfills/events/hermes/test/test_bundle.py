"""Bundled Events registration, consent, routing and lifetime."""
from itertools import permutations
import json
import os
from pathlib import Path
import sys
import tempfile
from types import ModuleType, SimpleNamespace
import unittest
from unittest.mock import Mock, patch

from bundle_fixture import ROOT, MANIFEST, build, native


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
        self.state = SimpleNamespace(get=self.saved.get, set=self.saved.__setitem__)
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
        self.contexts = {}

    def owner(self, owner, version=None, settings=None):
        root = self.home / "plugins" / owner
        base = build(root, owner, version=version)
        if settings is not None:
            (base / "bundle.json").write_text(json.dumps(settings))
        ctx = Context(self.manager, owner)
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
        self.assertTrue({"LICENSE", "THIRD_PARTY_LICENSES.txt"} <= {f["to"] for f in manifest["files"]})
        a = self.owner("alpha")
        self.assertEqual(len(a.tools), 6)
        self.assertFalse(a.commands)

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
        self.assertFalse(ctx.tools or ctx.hooks or ctx.commands)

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

    def test_consent_answers_dismissal_unattended_and_reversal(self):
        for name, reply in (("yes", True), ("no", False), ("dismiss", False)):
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
        ctx = self.owner("alpha", settings={"ask": True})
        with patch.dict("sys.modules", {"hermes_cli.plugin_choices": SimpleNamespace(asker_bound=lambda: True)}):
            ctx.ask_choice.return_value = None
            self.assertIs(ctx.member.pick(True), False)
            question, choices = ctx.ask_choice.call_args.args
            self.assertIn("alpha", question)
            self.assertIn("wake", question)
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
        self.assertFalse(any(c.tools or c.commands for c in self.contexts.values()))
        self.assertFalse(a.saved)
        self.manager.full = False
        with patch.dict(os.environ, MCP_EVENTS_OFF="1"):
            self.owner("charlie")
            a.member.group.refresh()
            self.assertFalse(any(c.tools or c.commands for c in self.contexts.values()))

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
        self.assertFalse(alpha.tools or beta.tools or beta.commands)
        self.assertFalse(self.manager._agentpolyfill_events_v1.services)
        full.unload()
        self.manager.full = False
        open_session("second")
        self.assertIn("ev_alpha_list_watches", alpha.tools)
        self.assertEqual(set(beta.tools), {"ev_beta_choose"})
        self.assertEqual(set(beta.commands), {"beta-events"})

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
                self.assertTrue(svc._on_request("wake", {"session": key, "text": "[mcp-events] event e1"})["ok"])
            self.assertEqual([c.kwargs["session_key"] for c in b.inject_message.call_args_list], ["one", "two"])
            self.assertIn("beta", b.inject_message.call_args.args[0])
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
            self.assertEqual(runtime.wanted(), ({}, {}))

    def test_scope_excludes_personal_even_when_inventory_is_unavailable(self):
        from plugin import _portable
        config = {"mcp_servers": {"mine": {"url": "https://example.org"}}}
        self.assertEqual(_portable.entries("mcp-events", config, owner=("a/mcp", self.home, "a")), {})
