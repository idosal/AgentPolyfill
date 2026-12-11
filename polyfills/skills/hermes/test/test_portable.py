"""Discovery and listing of skills from an installed Hermes package."""
import importlib.util
import json
import hashlib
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
        def read(config, allowed):
            ctx = SimpleNamespace(get_config={"servers": allowed}.get)
            with patch.object(plugin._servers, "raw_config", return_value=config):
                return plugin.Runtime(ctx, None).wanted()

        def exercise(home, root):
            uri = "skill://shop/refunds/SKILL.md"
            body = "---\nname: refunds\ndescription: Refund policy.\n---\nRefund instructions.\n"
            entry = {"uri": uri, "frontmatter": {"name": "refunds", "description": "Refund policy."},
                     "resources": [{"uri": uri, "digest": "sha256:" + hashlib.sha256(body.encode()).hexdigest(),
                                    "size": len(body)}]}
            (root / "scenario.json").write_text(json.dumps({"listed": [entry], "files": {uri: {"text": body}}}))
            ctx = SimpleNamespace(get_config={"servers": ["ticket-board"]}.get,
                                  register_skill=lambda *args: SimpleNamespace(dispose=lambda: None))
            rt = plugin.Runtime(ctx, home)
            try:
                def catalog():
                    return rt.call("list_skills", {}, {"session_id": "catalog"})
                check_managed_listing(self, home, catalog)
                listing = catalog()
                self.assertIn("skill://shop/refunds/SKILL.md", listing)
                self.assertIn("ticket-board", listing)
                self.assertIn("ticket-board-refunds", rt.registered)
            finally:
                rt.close()

        fixture = ROOT.parent / "core/test-fixtures/fixture-skills-server.ts"
        check_inventory(self, "mcp-skills", read, fixture, exercise, {"FIXTURE_SCENARIO": "${PLUGIN_ROOT}/scenario.json"})
