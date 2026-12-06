"""Run Files slash commands in an installed Hermes gateway, with local fixtures and no model turns."""
import json
import os
import shlex
import sys
import tempfile
import unittest
from unittest.mock import patch

from files_fixture import REPO, ROOT, SCHEMAS, fixture_server, install

sys.path.insert(0, str(REPO / "tools/hermes"))
sys.path.insert(0, str(ROOT.parents[1] / "events/hermes/test"))
from bundled_gateway import bind_runtime, runtime, runtime_env
from harness import World
from portable_fixture import install as install_portable


class BundledGateway(unittest.TestCase):
    def test_catalog_transfer_and_owner_control(self):
        source, key, venv, executable = runtime()
        scratch = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.object(tempfile, "tempdir", scratch))
        self.enterContext(patch.dict(os.environ, TMPDIR=scratch))
        w = World({})
        self.addCleanup(w.close)
        bind_runtime(w.hermes_home, key, venv)
        empty = w.dir / "empty-skills"
        empty.mkdir()
        launcher = w.dir / "gateway"
        launcher.write_text("#!/bin/sh\nshift\nexec " + shlex.quote(str(executable)) + ' --run-module "$@"\n')
        launcher.chmod(0o700)
        self.enterContext(patch.dict(os.environ, HERMES_SRC=str(source), HERMES_PYTHON=str(launcher)))

        log = w.dir / "server-calls"
        transport = self.enterContext(fixture_server(log))
        server = {"type": "streamable-http", **transport}
        root = install(w.hermes_home, "alpha", {"alpha-shop": server}, events=True)
        install(w.hermes_home, "beta", {"beta-shop": server})
        install_portable(w.hermes_home, "other", {"other-shop": server})
        for family in ("events", "files"):
            (root / "mcp/lib" / family / "mcp.json").write_text(json.dumps({
                "$schema": SCHEMAS + "mcp.schema.json", "mcpServers": {family + "-decoy": server}}))
        w.write_config({**w.config, "mcp_servers": {"personal-shop": transport},
                        "plugins": {"enabled": ["alpha", "beta", "other"],
                                    "entries": {"alpha/runtime": {"allow_gateway_injection": True}}}})
        gateway = w.start(runtime_env(source, empty))
        session = w.session()

        def command(text):
            return gateway.request("slash.exec", {"session_id": session, "command": text})["output"]

        names = gateway.request("commands.catalog", {"session_id": session})["plugin_commands"]
        self.assertTrue({"alpha-files", "beta-files", "alpha-events"} <= names.keys(), names)
        self.assertIn("/alpha-files", command("beta-files servers"))
        listed = command("alpha-files servers")
        rows = [r.split(":")[0] for r in listed.splitlines() if r.startswith("- ")]
        self.assertEqual(set(rows), {"- alpha-shop", "- beta-shop"}, listed)
        self.assertIn("export_orders", command("alpha-files describe beta-shop export_orders"))
        decisions = []
        def choose(method, params):
            self.assertEqual(method, "clarify")
            question, = params["questions"]
            options = question["choices"]
            choice = options[-1] if options[-1] == "Show the rest" else decisions.pop(0)
            self.assertIn(choice, options)
            return {"answers": {"q0": choice}}
        gateway.answer = choose

        def calls():
            return [r for line in log.read_text().splitlines() if (r := json.loads(line))["method"] == "tools/call"]

        decisions.append("Do not call it")
        self.assertIn("not called", command("alpha-files call beta-shop export_orders"))
        self.assertFalse(calls())
        decisions.append("Call it and save its files")
        result = command("alpha-files call beta-shop export_orders")
        self.assertIn("orders.csv", result)
        download, = (w.hermes_home / "bundled-files/beta/downloads").rglob("orders.csv")
        self.assertEqual(download.read_text(), "id,total\n1,42\n2,17\n")
        self.assertEqual(len(calls()), 1)
        decisions.append("Not now")
        self.assertEqual(command("beta-files"), "Files for beta is off.")
        listed = command("alpha-files servers")
        self.assertIn("alpha-shop", listed)
        self.assertNotIn("beta-shop", listed)
        self.assertEqual(w.requests(), [])


if __name__ == "__main__":
    unittest.main(verbosity=2)
