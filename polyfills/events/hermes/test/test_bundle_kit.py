"""Two independently installed Python packages sharing one native runtime."""
from dataclasses import replace
import hashlib
import importlib.util
import time
import json
import os
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

import bundle_fixture
from bundle_fixture import MANIFEST, ROOT, build, native
from test_bundle import Context, Handle


def install_copies(root, name, version="1.0.0", settings=None):
    events = build(root, name, folder="mcp/lib/events")
    manifest = json.loads(MANIFEST.read_text())
    manifest["files"] = [
        {"from": "test/files_bundle.py", "to": "__init__.py"},
        *(entry for entry in manifest["files"] if entry["to"] in
          ("_bundle_kit.py", "_bundle_choice.py", "_portable.py", "_servers.py")),
    ]
    extension = manifest["entry"]["mcp/plugin.json"]["jsonSet"][-1]
    extension["path"][1] = "org.agentpolyfill.files"
    loader = manifest["entry"]["runtime/__init__.py"]["pythonRegister"]
    loader[:] = [line.replace("events", "files").replace("Events", "Files") for line in loader]
    with tempfile.TemporaryDirectory() as tmp:
        fixture = Path(tmp) / "manifest.json"
        fixture.write_text(json.dumps(manifest))
        with patch.object(bundle_fixture, "MANIFEST", fixture):
            files = build(root, name, folder="mcp/lib/files")
    (files / "version.json").write_text(json.dumps({"name": "mcp-files-hermes", "version": version}))
    (files / "SKILL.md").write_text("---\nname: read\ndescription: Read fixture files.\n---\n")
    if settings is not None:
        (files / "bundle.json").write_text(json.dumps(settings))
    return events, files


class Families(unittest.TestCase):
    def setUp(self):
        self.home = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
        self.manager = SimpleNamespace(home_path=self.home, has_tui_message_injector=True,
                                       has_gateway_message_injector=False)
        self.enterContext(patch.dict(sys.modules, hermes_constants=SimpleNamespace(get_hermes_home=lambda: self.home)))
        self.enterContext(patch.dict(sys.modules, {"hermes_cli.config": SimpleNamespace(read_raw_config=dict)}))
        self.full = set()

    def owner(self, name, version="1.0.0", *, ask=False, combine=True, saved=None, grant=True):
        root = self.home / "plugins" / name
        install_copies(root, name, version, None if ask is None else {"ask": ask, "combine": combine})
        ctx = Context(self.manager, name)
        ctx.has_plugin = self.full.__contains__
        ctx.settings["wake"] = grant
        ctx.skills = {}

        def register_skill(name, path):
            ctx.skills[name] = path
            return Handle(lambda: ctx.skills.pop(name, None))

        ctx.register_skill = register_skill
        ctx.saved.update(saved or {})
        mod = native(root, "kit_fixture_" + name)
        mod.register(ctx)
        self.addCleanup(ctx.unload)
        ctx.events = sys.modules[mod.__name__ + "._events"]
        ctx.files = sys.modules[mod.__name__ + "._files"]
        return ctx

    def test_automatic_exclusions_expire_and_follow_local_script_changes(self):
        ctx = self.owner("alpha")
        kit = sys.modules[ctx.events.__name__ + "._bundle_kit"]
        root = self.home / "plugins/alpha"
        folder = root / "mcp/lib/events"
        script = root / "mcp/feed.py"
        script.write_bytes(b"first")
        hint = {"expiresAt": int(time.time() * 1000) + 60000,
                "inputs": [["mcp/feed.py", hashlib.sha256(b"first").hexdigest()]]}
        def exclude(auto):
            value = {"skipServers": ["feed"]}
            if auto:
                value["autoDiscovery"] = auto
            (folder / "bundle.json").write_text(json.dumps(value))
            return kit.capability_exclusions(folder, "alpha")
        api = SimpleNamespace(portable_mcp_server_name=lambda key, name: key + "/" + name)
        with patch.dict(sys.modules, {"hermes_cli.plugins_manifest": api}):
            self.assertEqual(exclude(hint), ["alpha/feed"])
            self.assertEqual(exclude(dict(hint, inputs=[])), [])
            self.assertEqual(exclude(dict(hint, byServer=[["other", [0]]])), [])
            self.assertEqual(exclude(dict(hint, byServer=[["feed", [-1]]])), [])
            more = hint["inputs"] + [["mcp/another.py", "missing"]]
            self.assertEqual(exclude(dict(hint, inputs=more, byServer=[["feed", [0]]])), ["alpha/feed"])
            self.assertEqual(exclude(dict(hint, inputs=more, byServer=[["feed", [1]]])), [])
            self.assertEqual(exclude(dict(hint, expiresAt=1)), [])
            source = root / "mcp/mcp.json"
            server = {"command": "python", "args": ["feed.py", "empty"]}
            source.write_text(json.dumps({"mcpServers": {"feed": server}}))
            digest = hashlib.sha256(json.dumps(["feed", server], separators=(",", ":")).encode()).hexdigest()
            current = dict(hint, version=2, byServer=[["feed", [0], "mcp/mcp.json", digest]])
            self.assertEqual(exclude(current), ["alpha/feed"])
            (root / "bun.lock").write_text("changed")
            self.assertEqual(exclude(current), [])
            (root / "bun.lock").unlink()
            server["args"][1] = "events"
            source.write_text(json.dumps({"mcpServers": {"feed": server}}))
            self.assertEqual(exclude(current), [])
            script.write_bytes(b"second")
            self.assertEqual(exclude(hint), [])
            self.assertEqual(exclude(None), ["alpha/feed"])

    def test_two_families_one_runtime(self):
        ctx = self.owner("alpha")
        events = self.manager._agentpolyfill_events_v1.members["alpha"]
        files = self.manager._agentpolyfill_files_v1.members["alpha"]
        self.assertIs(events.ctx, files.ctx)
        self.assertIsNot(events.group, files.group)
        self.assertIsNot(ctx.files.kit, ctx.events._bundled.kit)
        self.assertEqual(set(ctx.commands), {"alpha-files", "alpha-events"})
        self.assertEqual(set(ctx.skills), {"fi_alpha_read"})
        self.assertEqual(json.loads(ctx.tools["fi_alpha_owners"]({})), ["alpha"])
        self.assertIn("ev_alpha_list_watches", ctx.tools)
        self.assertEqual(files.root, self.home / "plugins/alpha")
        self.assertEqual(files.state_folder, self.home / "bundled-files/alpha")
        self.assertEqual(events.group.services["alpha"]._state(), self.home / "bundled-events/alpha")
        self.assertNotEqual(events.picker_marker, files.picker_marker)
        loader = (files.root / "runtime/__init__.py").read_text()
        for family in (ctx.events._bundled.EVENTS, ctx.files.FILES):
            self.assertIn(family.warning_flag, loader)

    def test_shipped_loader_and_kit_match_the_family_and_shared_source(self):
        family = self.owner("alpha").events._bundled.EVENTS
        manifest = json.loads(MANIFEST.read_text())
        self.assertEqual(manifest["entry"]["runtime/__init__.py"]["pythonRegister"], family.python_register())
        files = {entry["to"]: entry["from"] for entry in manifest["files"]}
        for name in ("_bundle_kit.py", "_bundle_choice.py"):
            self.assertEqual((ROOT / files[name]).read_bytes(), (ROOT.parents[2] / "tools/hermes/shared" / name).read_bytes())
        source = (ROOT / files["_bundle_kit.py"]).read_bytes()
        for manifest in ROOT.parents[1].glob("*/hermes/bundle-manifest.json"):
            asset, = (f for f in json.loads(manifest.read_text())["files"] if f["to"] == "_bundle_kit.py")
            self.assertEqual((manifest.parent / asset["from"]).read_bytes(), source, str(manifest))

    def test_full_and_global_switches_apply_to_one_family(self):
        self.full.add("mcp-events")
        ctx = self.owner("alpha")
        group = self.manager._agentpolyfill_files_v1
        self.assertEqual(set(ctx.tools), {"fi_alpha_owners"})
        self.full.clear()
        self.full.add("mcp-files")
        group.refresh()
        self.manager._agentpolyfill_events_v1.refresh()
        self.assertFalse(ctx.skills or group.services)
        self.assertIn("ev_alpha_get_event", ctx.tools)
        self.assertIn("mcp-files", ctx.commands["alpha-files"](""))
        self.full.clear()
        full_ctx = Context(self.manager, "mcp-files")
        ctx.files.kit.full_loaded(full_ctx, ctx.files.FILES)
        group.refresh()
        self.assertNotIn("fi_alpha_owners", ctx.tools)
        full_ctx.unload()
        with patch.dict(os.environ, MCP_FILES_OFF="1"):
            group.refresh()
            self.assertIn("MCP_FILES_OFF", ctx.commands["alpha-files"](""))
            self.assertNotIn("fi_alpha_owners", ctx.tools)
            self.assertIn("ev_alpha_get_event", ctx.tools)
        with patch.dict(os.environ, MCP_EVENTS_OFF="1"):
            group.refresh()
            self.assertIn("fi_alpha_owners", ctx.tools)

    def test_each_spelling_of_a_family_switch(self):
        ctx = self.owner("alpha")
        family = replace(ctx.files.FILES, off="MCP_SKILLS_DISABLED", off_aliases=("MCP_SKILLS_OFF",))
        for switch in (family.off, *family.off_aliases):
            with self.subTest(switch=switch), patch.dict(os.environ, {switch: "1"}):
                self.assertEqual(family.off_switch(), switch)
                self.assertIsNone(ctx.files.FILES.off_switch())

    def test_default_question_saved_answers_and_no_gateway_grant(self):
        ctx = self.owner("alpha", ask=None, grant=False)
        member = self.manager._agentpolyfill_files_v1.members["alpha"]
        command = ctx.commands["alpha-files"]
        self.assertEqual(set(ctx.tools), {"fi_alpha_choose"})
        with patch.object(member, "interactive", return_value=False):
            member.turn(user_message="Hello")
            self.assertNotIn("allow_gateway_injection", command(""))
            ctx.ask_choice.assert_not_called()
        ask = Mock(return_value={"outcome": "submitted", "answers": {"q0": "Not now"}})
        host = SimpleNamespace(get_active_subagent_parent=lambda: SimpleNamespace(clarify_callback=ask))
        with patch.object(member, "interactive", return_value=True), patch.dict(sys.modules, {
                "agent.subagent_lifecycle": host,
                "hermes_cli.plugin_choices": SimpleNamespace(asker_bound=lambda: True)}):
            member.turn(user_message="Hello")
            member.turn(user_message="Hello again")
            self.assertTrue(member.picker_marker.is_file())
            ask.assert_called_once()
            question, = ask.call_args.args[0]
            self.assertEqual(question["question"], "Turn on Files for alpha? Change your answer with /alpha-files.")
            self.assertEqual(question["choices"], ["Not now", "Turn on"])
            self.assertEqual(ctx.saved, {"mcp-files.bundle.enabled": False})
            self.assertFalse(ctx.tools)
            self.assertEqual(command(""), "Files for alpha is on.")
            self.assertEqual(ctx.saved, {"mcp-files.bundle.enabled": True})
            self.assertEqual(json.loads(ctx.tools["fi_alpha_owners"]({})), ["alpha"])
        self.assertIn("allow_gateway_injection", ctx.commands["alpha-events"](""))
        self.assertIn("inactive", ctx.tools["fi_alpha_owners"]({}))

    def test_already_saved_off_stays_out_of_a_combined_default_on_copy(self):
        a = self.owner("alpha", saved={"mcp-events.bundle.enabled": False})
        b = self.owner("beta", "2.0.0", saved={"mcp-files.bundle.enabled": False})
        self.assertEqual(json.loads(a.tools["fi_alpha_owners"]({})), ["alpha"])
        self.assertFalse(b.skills)
        self.assertIn("ev_beta_get_event", b.tools)
        self.assertNotIn("ev_alpha_get_event", a.tools)

    def test_newest_copy_then_name_serves_the_union_and_solo_serves_alone(self):
        z = self.owner("zulu", "1.0.0")
        retired = z.tools["fi_zulu_owners"]
        b = self.owner("beta", "1.0.0")
        self.assertEqual(json.loads(b.tools["fi_beta_owners"]({})), ["beta", "zulu"])
        self.assertIn("inactive", retired({}))
        a = self.owner("yankee", "1.1.0")
        solo = self.owner("solo", "9.0.0", combine=False)
        self.assertFalse(z.skills or b.skills)
        self.assertEqual(json.loads(a.tools["fi_yankee_owners"]({})), ["beta", "yankee", "zulu"])
        self.assertEqual(json.loads(solo.tools["fi_solo_owners"]({})), ["solo"])
        a.unload()
        self.assertEqual(json.loads(b.tools["fi_beta_owners"]({})), ["beta", "zulu"])

    def test_plugin_host_registers_only_commands(self):
        with patch.dict(os.environ, HERMES_PLUGIN_HOST_PROCESS="1"):
            ctx = self.owner("alpha")
            self.assertEqual(set(ctx.commands), {"alpha-events", "alpha-files"})
            self.assertFalse(ctx.tools or ctx.hooks or ctx.skills)
            self.assertEqual(ctx.commands["alpha-files"](""), "Files for alpha is unavailable in Hermes plugin-host isolation.")

    def test_replacing_an_unanswered_copy_releases_its_picker(self):
        first = self.owner("alpha", ask=True)
        second = Context(self.manager, "alpha")
        second.has_plugin = self.full.__contains__
        sys.modules["kit_fixture_alpha"].register(second)
        self.addCleanup(second.unload)
        first.unload()
        self.assertNotIn("fi_alpha_choose", first.tools)
        self.assertIn("fi_alpha_choose", second.tools)
        self.assertIn("alpha-files", second.commands)

    def test_existing_tool_and_skill_survive_other_family_registration(self):
        ctx = self.owner("alpha", ask=True)
        events = self.manager._agentpolyfill_events_v1.members["alpha"]
        files = self.manager._agentpolyfill_files_v1.members["alpha"]
        first = Mock(return_value="first")
        register = ctx.events._bundled.kit.register_name
        tool = register(events, "tool", "fi_alpha_owners", toolset=ctx.plugin_id, handler=first, schema={})
        skill = register(events, "skill", "fi_alpha_read", path=events.folder / "first.md")
        try:
            with self.assertLogs("mcp-files", level="WARNING") as logs, patch.object(files, "interactive", return_value=True), \
                    patch.object(files, "pick", return_value=True):
                self.assertEqual(ctx.commands["alpha-files"](""), "Files for alpha is on.")
            self.assertIn("tool fi_alpha_owners", logs.output[0])
            self.assertIn("skill alpha:fi_alpha_read", logs.output[1])
            self.assertEqual(ctx.tools["fi_alpha_owners"]({}), "first")
            self.assertEqual(ctx.skills["fi_alpha_read"], events.folder / "first.md")
            ctx.saved["mcp-files.bundle.enabled"] = False
            files.group.refresh()
            self.assertIn("fi_alpha_owners", ctx.tools)
            self.assertIn("fi_alpha_read", ctx.skills)
        finally:
            skill.dispose()
            tool.dispose()
        ctx.saved["mcp-files.bundle.enabled"] = True
        files.group.refresh()
        with patch.object(files, "interactive", return_value=True):
            self.assertEqual(json.loads(ctx.tools["fi_alpha_owners"]({})), ["alpha"])


@unittest.skipUnless(importlib.util.find_spec("hermes_cli"), "requires Hermes")
class PortableBundleInventory(unittest.TestCase):
    def test_members_read_only_the_owners_portable_mcp_declarations(self):
        from hermes_constants import set_hermes_home_override, reset_hermes_home_override
        from hermes_cli.plugins import get_plugin_manager
        from portable_fixture import install, SCHEMAS

        home = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
        self.addCleanup(reset_hermes_home_override, set_hermes_home_override(home))
        root = home / "plugins/alpha"
        events, files = install_copies(root, "alpha", settings={"ask": False})
        server = {"type": "streamable-http", "url": "https://server.example/mcp"}
        for folder, name in ((events, "events-decoy"), (files, "files-decoy"), (root / "mcp", "board")):
            (folder / "mcp.json").write_text(json.dumps({"$schema": SCHEMAS + "mcp.schema.json",
                                                        "mcpServers": {name: server}}))
        install(home, "other", {"other-board": server})
        config = {"plugins": {"enabled": ["alpha", "other"]}, "mcp_servers": {"personal": {"url": server["url"]}}}
        (home / "config.yaml").write_text(json.dumps(config))
        manager = get_plugin_manager()
        manager.discover_and_load()
        for group in (manager._agentpolyfill_files_v1, manager._agentpolyfill_events_v1):
            member = group.members["alpha"]
            self.assertEqual(member.servers(config), ({"board": {"url": server["url"]}}, {}))
