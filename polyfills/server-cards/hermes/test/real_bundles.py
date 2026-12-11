"""List Cards and Events through the installed Hermes gateway without submitting a model turn."""
import json
import os
from pathlib import Path
import shlex
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

from cards_fixture import EVENT_TEST, REPO, ROOT, SCHEMA, install



class InstalledInventory(unittest.TestCase):
    def test_owner_inventory_and_discovery(self):
        sys.path[:] = [p for p in sys.path if Path(p).resolve() != ROOT / "test"]
        from hermes_cli.plugins import get_plugin_manager
        from tools.registry import registry

        manager = get_plugin_manager()
        manager.discover_and_load()
        member = manager._agentpolyfill_events_v1.members["alpha"]
        self.assertEqual(set(member.servers()[0]), {"owner-docs"})
        home = Path(os.environ["HERMES_HOME"])
        origin, = json.loads((home / "plugins/alpha/mcp/lib/server-cards/bundle.json").read_text())["origins"]
        def lookup(domain):
            return json.loads(registry.dispatch("sc_alpha_discover_mcp_servers", {"domain": domain},
                                                scope=manager.scope_key, session_id="local"))
        self.assertIn("hermes mcp add 'plain' --url '" + origin + "/mcp'", lookup(origin)["result"])
        self.assertIn("does not list", lookup("http://localhost:9022")["error"])


class BundledGateway(unittest.TestCase):
    def catalog(self, *, full=False):
        sys.path[:0] = [str(EVENT_TEST), str(REPO / "tools/hermes")]
        from bundled_gateway import bind_runtime, runtime, runtime_env
        from card_fixture import CardFixture
        from gateway import clean_env
        from harness import World
        source, key, venv, launcher = runtime()
        world = World({"mcp-server-cards": ROOT / "plugin"} if full else {})
        self.addCleanup(world.close)
        bind_runtime(world.hermes_home, key, venv)
        empty = world.dir / "empty-skills"
        empty.mkdir()
        executable = os.environ.get("HERMES_BIN") or shutil.which("hermes") or launcher
        shim = world.dir / "gateway"
        shim.write_text("#!/bin/sh\nshift\nexec " + shlex.quote(str(executable)) + ' --run-module "$@"\n')
        shim.chmod(0o700)
        self.enterContext(patch.dict(os.environ, HERMES_SRC=str(source), HERMES_PYTHON=str(shim)))
        site = CardFixture()
        self.addCleanup(site.close)
        server = {"type": "streamable-http", "url": site.url + "/mcp"}
        alpha = install(world.hermes_home, "alpha", [site.url], events=True, servers={"owner-docs": server})
        copies = alpha / "mcp/lib"
        (copies / "server-cards/mcp.json").write_text(json.dumps({
            "$schema": SCHEMA + "mcp.schema.json", "mcpServers": {"cards-decoy": server}}))
        (copies / "events/bundle.json").write_text('{"origins":["http://localhost:9022"]}')
        install(world.hermes_home, "beta", [])
        enabled = ["alpha", "beta"] + (["mcp-server-cards"] if full else [])
        if full:
            install(world.hermes_home, "gamma", [site.url], settings={"ask": True})
            enabled.append("gamma")
        world.write_config({**world.config, "plugins": {"enabled": enabled,
                           "entries": {"alpha/runtime": {"allow_gateway_injection": True}}}})
        env = runtime_env(source, empty)
        if not full:
            subprocess.run([executable, "--run-module", "unittest", "discover", "-s", str(ROOT / "test"),
                            "-p", "real_bundles.py", "-k", "InstalledInventory", "-v"], cwd=world.dir,
                           env=clean_env(world.dir, env), timeout=60, check=True)
            self.assertTrue(site.requests)
            self.assertTrue(all(method == "GET" for method, _, _ in site.requests))
        gateway = world.start(env)

        def names():
            sid = world.session()
            result = gateway.request("tools.show", {"session_id": sid})
            return {tool["name"] for section in result["sections"] for tool in section["tools"]}

        listed = names()
        self.assertEqual(len([n for n in listed if n.startswith("ev_alpha_")]), 6)
        full_tools = {"discover_mcp_servers", "add_mcp_server", "remove_mcp_server"}
        self.assertEqual(listed & full_tools, full_tools if full else set())
        self.assertEqual({n for n in listed if n.startswith("sc_")},
                         set() if full else {"sc_alpha_discover_mcp_servers"})
        if not full:
            sid = world.session()
            for reply in ("Not now", "Turn on"):
                def choose(method, params):
                    self.assertEqual(method, "clarify")
                    question, = params["questions"]
                    self.assertEqual(question["choices"], ["Not now", "Turn on"])
                    return {"answers": {"q0": reply}}
                gateway.answer = choose
                response = gateway.request("slash.exec", {"session_id": sid, "command": "alpha-cards"})
                self.assertEqual(response["output"], "Server Cards for alpha is " + ("off." if reply == "Not now" else "on."))
                listed = names()
                self.assertEqual("sc_alpha_discover_mcp_servers" in listed, reply == "Turn on")
                self.assertIn("ev_alpha_get_event", listed)
        self.assertEqual(world.requests(), [])

    def setUp(self):
        scratch = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.object(tempfile, "tempdir", scratch))
        self.enterContext(patch.dict(os.environ, TMPDIR=scratch))

    def test_copy_and_events(self):
        self.catalog()

    def test_full_takes_over(self):
        self.catalog(full=True)


if __name__ == "__main__":
    unittest.main(defaultTest="BundledGateway", verbosity=2)
