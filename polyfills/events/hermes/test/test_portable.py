"""Discovery from the installed Hermes plugin inventory."""
import importlib.util
import json
import os
import shutil
import sys
import tempfile
import time
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import plugin
from portable_fixture import check_managed_listing, check_inventory, install


@unittest.skipUnless(importlib.util.find_spec("hermes_cli"), "requires Hermes")
class Portable(unittest.TestCase):
    def test_stdio_children_use_the_served_profile_or_their_explicit_home(self):
        from hermes_constants import reset_hermes_home_override, set_hermes_home_override
        from hermes_cli.plugins import get_plugin_manager

        home = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
        self.assertNotEqual(str(home), os.environ.get("HERMES_HOME"))
        self.addCleanup(reset_hermes_home_override, set_hermes_home_override(home))
        package = {"type": "stdio", "command": "node", "args": ["./profile.mjs", "package"],
                   "env": {"FIXTURE_UPSTREAM": "${PLUGIN_ROOT}/upstream"}}
        root = install(home, "ticket-kit", {"package": package})
        (root / "upstream").touch()
        fixture = Path(__file__).resolve().parents[2] / "claude-code/test/fixture-events-server.ts"
        shutil.copyfile(fixture, root / fixture.name)
        (root / "profile.mjs").write_text(
            "import { writeFileSync } from 'node:fs';\n"
            "writeFileSync(process.argv[2], JSON.stringify(process.env.HERMES_HOME ?? null));\n"
            "await import('./fixture-events-server.ts');\n")
        personal = {"command": "node", "args": ["./profile.mjs", "personal"], "cwd": str(root),
                    "env": {"FIXTURE_UPSTREAM": str(root / "upstream")}}
        override = {**personal, "args": ["./profile.mjs", "override"],
                    "env": {**personal["env"], "HERMES_HOME": str(root)}}
        (home / "config.yaml").write_text(json.dumps({"plugins": {"enabled": ["ticket-kit"]},
                    "mcp_servers": {"personal": personal, "override": override}}))
        get_plugin_manager().discover_and_load()
        for name, expected in (("package", home), ("personal", home), ("override", root)):
            with self.subTest(server=name):
                ctx = SimpleNamespace(get_config={"servers": [name]}.get)
                runtime = plugin.Runtime(ctx, home)
                try:
                    self.assertIn("ticket.created", runtime.call("list_event_types", {}, {"session_id": "catalog"}))
                    self.assertEqual(json.loads((root / name).read_text()), str(expected))
                finally:
                    runtime.close()

    def test_plugin_servers_follow_host_registration_and_grants(self):
        def read(config, allowed):
            ctx = SimpleNamespace(get_config={"servers": allowed}.get)
            with patch.object(plugin._servers, "raw_config", return_value=config):
                return plugin.Runtime(ctx, None).wanted()
        def exercise(home, root):
            (root / "upstream").touch()
            ctx = SimpleNamespace(get_config={"servers": ["ticket-board"]}.get, inject_message=Mock(return_value=True))
            rt = plugin.Runtime(ctx, home)
            try:
                def catalog():
                    return rt.call("list_event_types", {}, {"session_id": "catalog"})
                check_managed_listing(self, home, catalog)
                listing = catalog()
                self.assertIn("ticket.created", listing)
                self.assertIn("ticket-board", listing)
                manifest = root / "mcp.json"
                hidden = root / "mcp.disabled"
                manifest.rename(hidden)
                try:
                    reply = rt._on_request("wake", {"session": "catalog", "text": "Event available"}, rt.started_with[0])
                    self.assertFalse(reply["ok"])
                    ctx.inject_message.assert_not_called()
                    deadline = time.monotonic() + 5
                    while rt.helper and time.monotonic() < deadline:
                        time.sleep(0.05)
                    self.assertIsNone(rt.helper)
                finally:
                    hidden.rename(manifest)
            finally:
                rt.close()

        fixture = Path(__file__).resolve().parents[2] / "claude-code/test/fixture-events-server.ts"
        check_inventory(self, "mcp-events", read, fixture, exercise, {"FIXTURE_UPSTREAM": "${PLUGIN_ROOT}/upstream"})

    def test_inventory_failures_only_describe_package_servers(self):
        from contextlib import redirect_stderr
        from io import StringIO
        from hermes_cli.plugins import get_plugin_manager
        from hermes_constants import get_hermes_home
        from hermes_cli.config_read_errors import FailedConfigRead
        home = Path(get_hermes_home()).resolve()
        manager = get_plugin_manager()
        secret = "private-value-from-loader"
        native = {"mine": {"url": "https://example.org"}}
        profile = {"plugins": {"enabled": ["ticket-kit"]}, "mcp_servers": native}
        self.enterContext(patch.object(plugin._portable, "_reported", set()))
        host_list = "run hermes plugins list."
        tests = [
            ("profile", FailedConfigRead(error=ValueError(secret)), {}, "Hermes could not read the profile config.yaml, so run hermes config check."),
            ("plugins", {**profile, "plugins": []}, {}, "Hermes could not read the plugins entry in the profile config.yaml, so run hermes config check."),
            ("profile servers", {"mcp_servers": []}, {}, "Hermes could not read the mcp_servers entry in the profile config.yaml, so run hermes config check."),
            ("enabled", {"plugins": {"enabled": ""}}, {}, "Hermes could not read the plugins.enabled list in the profile config.yaml, so run hermes config check."),
            ("packages", profile, {"_plugins": None}, "Hermes could not read its installed plugin inventory, so " + host_list),
            ("registry", profile, {"get_portable_mcp_servers": Mock(side_effect=ValueError(secret))},
             "Hermes could not read its portable MCP server registry, so " + host_list),
            ("owners", profile, {"get_portable_mcp_server_plugins": Mock(return_value=None)},
             "Hermes could not read its portable MCP server owner registry, so " + host_list),
            ("profile mismatch", profile, {"home_path": home.parent},
             "Hermes could not confirm that its plugin registry belongs to the active profile, so " + host_list),
        ]
        ctx = SimpleNamespace(get_config={}.get)
        for label, config, overrides, reason in tests:
            with self.subTest(label=label), patch.multiple(manager, **{
                    "get_portable_mcp_servers": Mock(return_value={"tickets": {}}),
                    "get_portable_mcp_server_plugins": Mock(return_value={"tickets": "ticket-kit"}), **overrides
                    }):
                stream = StringIO()
                with redirect_stderr(stream):
                    for _ in range(2):
                        servers, skipped = plugin.Runtime(ctx, home).wanted(config)
                        self.assertEqual(servers, native if config.get("mcp_servers") == native else {})
                        self.assertIn(reason, skipped.values())
                self.assertEqual(stream.getvalue().splitlines(), [reason])
                self.assertNotIn(secret, str(skipped))

    def test_a_hermes_without_package_identities_is_named_as_too_old(self):
        self.enterContext(patch.object(plugin._portable, "_reported", set()))
        self.enterContext(patch.dict(sys.modules, {"hermes_cli.plugin_identity": None}))
        native = {"mine": {"url": "https://example.org"}}
        found = plugin._portable.entries("mcp-events", {"plugins": {"enabled": ["ticket-kit"]}, "mcp_servers": native})
        self.assertEqual(found, native)
        self.assertEqual(list(found.unavailable.values()), [plugin._portable.TOO_OLD])

    def test_managed_policy_and_package_diagnostics_preserve_their_scope(self):
        from hermes_cli.plugins import get_plugin_manager
        from hermes_constants import reset_hermes_home_override, set_hermes_home_override
        home = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
        self.addCleanup(reset_hermes_home_override, set_hermes_home_override(home))
        server = {"type": "streamable-http", "url": "https://example.org"}
        a = install(home, "alpha", {"first": server})
        b = install(home, "beta", {"second": server})
        profile = {"plugins": {"enabled": ["alpha", "beta"]}, "mcp_servers": {"mine": {"url": server["url"]}}}
        (home / "config.yaml").write_text(json.dumps(profile))
        get_plugin_manager().discover_and_load()
        ctx = SimpleNamespace(get_config={}.get)
        def full():
            return plugin.Runtime(ctx, home).wanted(profile)
        def scoped():
            return plugin._portable.entries("mcp-events", profile, owner=("alpha", a, "alpha"))
        with patch("hermes_cli.managed_scope.load_managed_config", return_value={"mcp_servers": []}):
            granted, skipped = full()
            self.assertEqual(set(granted), {"mine"})
            self.assertIn("Hermes could not read the mcp_servers entry in managed config.yaml, so open that file.", skipped.values())
            self.assertFalse(scoped())
        with patch("hermes_cli.managed_scope.load_managed_config", side_effect=Exception("private parser details")):
            with self.assertRaises(plugin._portable.ConfigError):
                full()
            runtime = plugin.Runtime(ctx, home)
            with patch.object(plugin._servers, "raw_config", return_value=profile):
                reply = json.loads(runtime.call("list_event_types", {}, {"session_id": "catalog"}))
            catalog = json.loads(reply["result"].split("\n", 1)[1])
            self.assertEqual(catalog, {"servers": [], "unavailable": [
                {"name": "(inventory)", "why": plugin._portable.MANAGED}]})
            self.assertIsNone(runtime.helper)
        (b / "plugin.json").write_text("{")
        (a / "mcp.json").write_text('{"secret":"private value"}')
        granted, skipped = full()
        self.assertEqual(set(granted), {"mine"})
        for key, file in (("alpha", "mcp.json"), ("beta", "plugin.json")):
            self.assertIn(f"Hermes could not confirm package server declarations in {file} for {key}, "
                          f"so open the installed package's {file}.", skipped.values())
        inventory = scoped()
        self.assertFalse(inventory)
        self.assertEqual(set(inventory.unavailable), {"(package alpha)"})
        self.assertNotIn("private", str(skipped))
