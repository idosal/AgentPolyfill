"""Run the installed Hermes gateway against two local publishers without a model turn.

    python3 -B polyfills/tasks/hermes/test/real_bundles.py
    python3 -B polyfills/tasks/hermes/test/real_bundles.py --suite
    python3 -B polyfills/tasks/hermes/test/real_bundles.py --full-plugin
"""
from contextlib import contextmanager
import json
import os
from pathlib import Path
import re
import runpy
import shlex
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

from tasks_fixture import EVENT_TEST, FIXTURE, REPO, ROOT, SCHEMAS, TOOL_NAMES, install

sys.path[:0] = [str(EVENT_TEST), str(REPO / "tools/hermes")]
from bundled_gateway import bind_runtime, runtime, runtime_env
from gateway import clean_env
from harness import World
from portable_fixture import install as install_portable


@contextmanager
def gateway_launcher():
    source, key, venv, executable = runtime()
    binary = os.environ.get("HERMES_BIN") or executable
    start = World.start

    def installed(world):
        launcher = world.dir / "launcher"
        empty = world.dir / "empty-skills"
        if not launcher.exists():
            bind_runtime(world.hermes_home, key, venv)
            empty.mkdir()
            launcher.write_text("#!/bin/sh\nshift\nexec " + shlex.quote(str(binary)) + ' --run-module "$@"\n')
            launcher.chmod(0o700)
        with patch.dict(os.environ, HERMES_SRC=str(source), HERMES_PYTHON=str(launcher)):
            return start(world, runtime_env(source, empty))

    with tempfile.TemporaryDirectory() as tmp, patch.object(tempfile, "tempdir", tmp), \
            patch.dict(os.environ, TMPDIR=tmp), patch.object(World, "start", installed):
        yield


def adapter_suite():
    source, key, venv, executable = runtime()
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        empty = work / "empty-skills"
        (work / "home").mkdir()
        empty.mkdir()
        bind_runtime(work / "hermes", key, venv)
        return subprocess.run([os.environ.get("HERMES_BIN") or executable, "--run-module", "unittest", "discover",
                               "-s", str(ROOT / "test"), "-p", "test_*.py", "-v"],
                              cwd=work, env=clean_env(work, runtime_env(source, empty)), timeout=90).returncode


class GatewayBundles(unittest.TestCase):
    def test_live_task_keeps_polling_after_its_command_changes(self):
        world = World({})
        self.addCleanup(world.close)
        alpha = install(world.hermes_home, "alpha")
        install(world.hermes_home, "beta", version="1.0.0")
        log, port = world.dir / "requests", world.dir / "port"
        proc = subprocess.Popen(["node", str(FIXTURE), "--http", str(port)],
                                env={"PATH": os.environ["PATH"], "FIXTURE_LOG": str(log)})
        self.addCleanup(proc.wait, 5)
        self.addCleanup(proc.terminate)
        for _ in range(50):
            if port.is_file():
                break
            time.sleep(.1)
        server = {"type": "streamable-http", "url": "http://127.0.0.1:" + port.read_text() + "/mcp"}
        (alpha / "mcp/mcp.json").write_text(json.dumps({"$schema": SCHEMAS + "mcp.schema.json",
                                                       "mcpServers": {"jobs": server}}))
        world.write_config({**world.config, "plugins": {"enabled": ["alpha", "beta"]}})
        gw = world.start()
        sid = world.session()

        def command(text):
            return gw.request("slash.exec", {"session_id": sid, "command": text})["output"]

        def polls():
            return sum(json.loads(line)["method"] == "tasks/get" for line in log.read_text().splitlines())

        decisions = iter(["Approve", "Not now", "Approve"])
        def answer(method, params):
            self.assertEqual(method, "clarify")
            choice = next(decisions)
            self.assertIn(choice, params["questions"][0]["choices"])
            return {"answers": {"q0": choice}}
        gw.answer = answer
        started = command("beta-tasks start jobs ask {}")
        match = re.search(r"Started task (t-[0-9a-f]{6})", started)
        self.assertIsNotNone(match, started)
        self.assertEqual(command("beta-tasks"), "Tasks for beta is off.")
        before = polls()
        for _ in range(50):
            if polls() > before:
                break
            time.sleep(.1)
        self.assertGreater(polls(), before, "The successor did not resume polling the open task.")
        status = command("alpha-tasks get " + match[1])
        for _ in range(20):
            if "input_required" in status:
                break
            time.sleep(.2)
            status = command("alpha-tasks get " + match[1])
        self.assertIn("/alpha-tasks input", status)
        self.assertIn("Sent 1", command(f'alpha-tasks input {match[1]} Ada'))
        for _ in range(30):
            result = command("alpha-tasks result " + match[1])
            if "Hello, Ada!" in result:
                break
            time.sleep(.2)
        self.assertIn("Hello, Ada!", result)
        self.assertEqual(world.requests(), [])

    def test_commands_polling_choices_and_full_takeover(self):
        world = World({})
        self.addCleanup(world.close)
        home = world.hermes_home
        alpha = install(home, "alpha", events=True)
        beta = install(home, "beta", version="1.0.0")
        decoy = {"type": "stdio", "command": "node", "args": ["${PLUGIN_ROOT}/jobs.mjs"]}
        other = install_portable(home, "other", {"other-jobs": decoy})
        shutil.copyfile(FIXTURE, other / "jobs.mjs")
        for family in ("events", "tasks"):
            (alpha / "mcp/lib" / family / "mcp.json").write_text(json.dumps({
                "$schema": SCHEMAS + "mcp.schema.json", "mcpServers": {family + "-decoy": decoy}}))
        world.write_config({**world.config, "plugins": {"enabled": ["alpha", "beta", "other"],
                            "entries": {"alpha/runtime": {"allow_gateway_injection": True}}},
                            "mcp_servers": {"personal": {"command": "node", "args": [str(FIXTURE)]}}})
        gw = world.start()
        sid = world.session()

        def command(text):
            return gw.request("slash.exec", {"session_id": sid, "command": text})["output"]

        names = gw.request("commands.catalog", {"session_id": sid})["plugin_commands"]
        self.assertTrue({"alpha-tasks", "beta-tasks", "alpha-events"} <= names.keys())
        tools = {tool["name"] for section in gw.request("tools.show", {"session_id": sid})["sections"]
                 for tool in section["tools"]}
        self.assertIn("ev_alpha_get_event", tools)
        self.assertEqual({n for n in tools if n.startswith(("tk_", "tkx_"))},
                         {"tk_beta_" + n for n in TOOL_NAMES})
        self.assertIn("Tasks for alpha is on.", command("alpha-tasks status"))
        self.assertIn("1 configured", command("beta-tasks status"))
        self.assertIn("/beta-tasks", command("alpha-tasks servers"))
        listed = command("beta-tasks servers")
        self.assertEqual({row.partition(":")[0] for row in listed.splitlines() if row.startswith("- ")},
                         {"- alpha-jobs", "- beta-jobs"}, listed)
        self.assertIn("beta/runtime.allow_gateway_injection", listed)

        answers = iter(["Decline", "Approve", "Not now", "Turn on"])
        def choose(method, params):
            self.assertEqual(method, "clarify")
            question, = params["questions"]
            answer = next(answers)
            self.assertEqual(question["choices"], ["Decline", "Approve"] if answer in ("Decline", "Approve")
                             else ["Not now", "Turn on"])
            return {"answers": {"q0": answer}}
        gw.answer = choose

        def calls():
            return sum(json.loads(line)["method"] == "tools/call"
                       for line in (beta / "mcp/requests").read_text().splitlines())

        self.assertIn("not to start", command("beta-tasks start beta-jobs slow {}"))
        self.assertEqual(calls(), 0)
        started = command('beta-tasks start beta-jobs slow {"text":"on the gateway"}')
        handle = re.search(r"Started task (t-[0-9a-f]{6})", started)
        self.assertIsNotNone(handle, started)
        for _ in range(30):
            result = command("beta-tasks result " + handle[1])
            if "done: on the gateway" in result:
                break
            time.sleep(.2)
        self.assertIn("done: on the gateway", result)
        self.assertEqual(calls(), 1)
        self.assertEqual(command("alpha-tasks"), "Tasks for alpha is off.")
        self.assertNotIn("alpha-jobs", command("beta-tasks servers"))
        self.assertEqual(command("alpha-tasks"), "Tasks for alpha is on.")
        self.assertIn("alpha-jobs", command("beta-tasks servers"))
        self.assertEqual(world.requests(), [])

        world.stop()
        shutil.copytree(ROOT / "plugin", home / "plugins/mcp-tasks", ignore=shutil.ignore_patterns("__pycache__"))
        world.config["plugins"]["enabled"].append("mcp-tasks")
        world.write_config(world.config)
        gw = world.start()
        sid = world.session()
        self.assertIn("mcp-tasks", gw.request("commands.catalog", {"session_id": sid})["plugin_commands"])
        self.assertIn("mcp-tasks plugin is handling Tasks", command("beta-tasks servers"))
        tools = {tool["name"] for section in gw.request("tools.show", {"session_id": sid})["sections"]
                 for tool in section["tools"]}
        self.assertTrue(TOOL_NAMES <= tools)
        self.assertFalse(any(n.startswith(("tk_", "tkx_")) for n in tools))
        self.assertEqual(world.requests(), [])


if __name__ == "__main__":
    if sys.argv[1:] == ["--suite"]:
        sys.exit(adapter_suite())
    with gateway_launcher():
        if sys.argv[1:] == ["--full-plugin"]:
            runpy.run_path(str(ROOT / "test/gateway.py"), run_name="__main__")
        else:
            unittest.main(verbosity=2)
