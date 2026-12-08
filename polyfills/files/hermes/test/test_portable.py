"""File permissions for an installed portable MCP server."""
import importlib.util
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import plugin
sys.path.insert(0, str(ROOT.parents[1] / "events/hermes/test"))
from portable_fixture import check_managed_listing, check_inventory


class Portable(unittest.TestCase):
    @unittest.skipUnless(importlib.util.find_spec("hermes_cli"), "requires Hermes")
    def test_plugin_servers_follow_host_registration_and_grants(self):
        # The suite also contains a gateway.py command. Resolve gateway from Hermes.
        self.enterContext(patch.object(sys, "path", [p for p in sys.path if Path(p).resolve() != ROOT / "test"]))
        from gateway.session_context import set_session_vars, clear_session_vars
        tokens = set_session_vars(session_key="chat", session_id="catalog")
        self.addCleanup(clear_session_vars, tokens)
        settings = {}
        questions = []
        def decline(question, choices):
            questions.append(question)
            return choices[0]

        ctx = SimpleNamespace(get_config=settings.get, register_tool=lambda **kw: None, register_hook=lambda *args: None,
                              ask_choice=decline,
                              register_command=lambda name, handler, **kw: setattr(self, "command", handler),
                              on_unload=self.addCleanup)
        parser = plugin._servers.read_servers

        def read(config, allowed):
            settings["servers"] = allowed
            if not hasattr(self, "command"):
                plugin.register(ctx)
            tables = []

            def capture(*args, **kwargs):
                tables.append(parser(*args, **kwargs))
                raise ValueError("table captured before connecting")

            with patch.object(plugin._servers, "read_servers", capture):
                self.command("servers")
            return tables[0]

        def exercise(home, root):
            settings["servers"] = ["ticket-board"]
            check_managed_listing(self, home, lambda: self.command("servers"))
            listing = self.command("servers")
            self.assertIn("ticket-board:", listing)
            self.assertIn("export_orders", listing)
            declined = self.command("call ticket-board plain {}")
            self.assertIn("not called", declined.lower())
            self.assertEqual(len(questions), 1)
            self.assertTrue((root / "pids").read_text().strip())

        fixture = ROOT.parent / "codex/test/fixture-files-server.mjs"
        check_inventory(self, "mcp-files", read, fixture, exercise, {"FIXTURE_PIDS": "${PLUGIN_ROOT}/pids"})
