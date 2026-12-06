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
from portable_fixture import check_inventory, install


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
                listing = rt.call("list_event_types", {}, {"session_id": "catalog"})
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
