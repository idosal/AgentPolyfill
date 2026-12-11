"""Exercise bundled ARD and Events in the installed Hermes gateway without a model turn."""
import json
import os
import shlex
import shutil
import sys
import tempfile
import unittest
from unittest.mock import patch

from ard_fixture import EVENT_TEST, REPO, ROOT, install

sys.path[:0] = [str(EVENT_TEST), str(REPO / "tools/hermes")]
from bundled_gateway import bind_runtime, runtime, runtime_env
from card_fixture import CardFixture
from harness import World


class BundledGateway(unittest.TestCase):
    def setUp(self):
        scratch = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.object(tempfile, "tempdir", scratch))
        self.enterContext(patch.dict(os.environ, TMPDIR=scratch))

    def catalog(self, full=False):
        source, key, venv, launcher = runtime()
        world = World({"ard-discovery": ROOT / "plugin"} if full else {})
        self.addCleanup(world.close)
        bind_runtime(world.hermes_home, key, venv)
        empty = world.dir / "empty-skills"
        empty.mkdir()
        executable = os.environ.get("HERMES_BIN") or shutil.which("hermes") or launcher
        launch = [str(executable), "--run-module"]
        if sys.platform == "darwin" and shutil.which("sandbox-exec"):
            # Fence the gateway's descendants as well as the Python and Node fixture clients.
            policy = '(version 1)(allow default)(deny network-outbound (remote ip "*:*"))(allow network-outbound (remote ip "localhost:*"))'
            launch = ["sandbox-exec", "-p", policy, *launch]
        shim = world.dir / "gateway"
        shim.write_text("#!/bin/sh\nshift\nexec " + shlex.join(launch) + ' "$@"\n')
        shim.chmod(0o700)
        self.enterContext(patch.dict(os.environ, HERMES_SRC=str(source), HERMES_PYTHON=str(shim)))
        site = CardFixture()
        self.addCleanup(site.close)
        server = {"type": "streamable-http", "url": site.url + "/mcp"}
        settings = {"origins": [site.url], "registries": [site.url + "/registry"], "ask": False}
        alpha = install(world.hermes_home, "alpha", settings, events=True, servers={"publisher": server})
        # This fixture command drives the registered tools in a local session without a model turn.
        with (alpha / "runtime/__init__.py").open("a") as entry:
            entry.write("""
    def ard_fixture(raw_args, session_id=None):
        import json
        if raw_args == "servers":
            events = ctx._manager._agentpolyfill_events_v1.members["alpha"]
            return json.dumps(sorted(events.servers()[0]))
        tool, args = json.loads(raw_args)
        return ctx.dispatch_tool(tool, args, session_id=session_id)
    ctx.register_command("ard-fixture", ard_fixture)
""")
        (alpha / "mcp/lib/ard/mcp.json").write_text(json.dumps({"mcpServers": {"in-copy": server}}))
        (alpha / "mcp/lib/events/bundle.json").write_text('{"origins":["http://localhost:9011"]}')
        install(world.hermes_home, "empty", {})
        enabled = ["alpha", "empty"] + (["ard-discovery"] if full else [])
        world.write_config({**world.config, "plugins": {"enabled": enabled,
                           "entries": {"alpha/runtime": {"allow_gateway_injection": True}}}})
        gateway = world.start(runtime_env(source, empty))
        sid = world.session()

        def catalog():
            result = gateway.request("tools.show", {"session_id": sid})
            names = {tool["name"] for section in result["sections"] for tool in section["tools"]}
            self.assertEqual(len([n for n in names if n.startswith("ev_alpha_")]), 6)
            self.assertFalse(any(n.startswith("ard_empty_") for n in names))
            return {n for n in names if n.startswith("ard_")}

        if full:
            self.assertEqual(catalog(), {"ard_discover", "ard_search", "ard_add_mcp_server", "ard_remove_mcp_server"})
        else:
            self.assertEqual(catalog(), {"ard_alpha_choose"})
            for choice, expected in (("Not now", set()), ("Turn on", {"ard_alpha_copy_discover", "ard_alpha_copy_search"})):
                def choose(method, params):
                    self.assertEqual(method, "clarify")
                    question, = params["questions"]
                    self.assertIn("listed registries", question["question"])
                    self.assertEqual(question["choices"], ["Not now", "Turn on"])
                    return {"answers": {"q0": choice}}
                gateway.answer = choose
                answer = gateway.request("slash.exec", {"session_id": sid, "command": "alpha-ard"})
                self.assertEqual(answer["output"], "ARD for alpha is " + ("off." if choice == "Not now" else "on."))
                self.assertEqual(catalog(), expected)

            def fixture(args):
                command = "ard-fixture " + args
                response = gateway.request("slash.exec", {"session_id": sid, "command": command}, timeout=20)
                return json.loads(response["output"])

            self.assertEqual(fixture("servers"), ["publisher"])
            def lookup(domain):
                return fixture(json.dumps(["ard_alpha_copy_discover", {"domain": domain}]))
            self.assertIn("does not list", lookup("http://localhost:9011")["error"])
            self.assertIn("hermes mcp add 'plain'", lookup(site.url)["result"])
            # Hermes attaches the native approval route when the session's agent is ready.
            _, ready = gateway.wait_event(lambda event: event.get("session_id") == sid and
                                          event.get("type") in {"session.info", "error"}, timeout=60)
            self.assertEqual(ready["type"], "session.info", ready)
            for choice in ("deny", "once"):
                def approve(method, params):
                    self.assertEqual(method, "approval")
                    self.assertIn(site.url + "/registry/search", params["description"])
                    self.assertIn('"find local tools"', params["description"])
                    return {"choice": choice}
                gateway.answer = approve
                count = len(gateway.requests)
                result = fixture(json.dumps(["ard_alpha_copy_search", {"query": "find local tools"}]))
                self.assertEqual(len(gateway.requests), count + 1, result)
                self.assertEqual(gateway.requests[-1]["method"], "approval")
                if choice == "deny":
                    self.assertIn("error", result)
                    self.assertFalse(site.posts("/registry/search"))
                else:
                    self.assertIn(site.url + "/referral", result["result"])
                    self.assertEqual([p["query"]["text"] for p in site.posts("/registry/search")], ["find local tools"])
            self.assertFalse(site.posts("/referral"))
        self.assertEqual(world.requests(), [])

    def test_startup_consent_and_events(self):
        self.catalog()

    def test_enabled_full_plugin_takes_over(self):
        self.catalog(full=True)


if __name__ == "__main__":
    unittest.main(verbosity=2)
