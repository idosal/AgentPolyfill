"""Discovery from the installed Hermes plugin inventory."""
import importlib.util
import sys
import time
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import plugin
from portable_fixture import check_inventory


class Portable(unittest.TestCase):
    @unittest.skipUnless(importlib.util.find_spec("hermes_cli"), "requires Hermes")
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
