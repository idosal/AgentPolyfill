"""List the shipped tools and native skills in installed Hermes, without a model turn.

    python3 -B polyfills/skills/hermes/test/real_bundles.py
"""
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

from skills_fixture import EVENT_TEST, REPO, ROOT, SCHEMA, install


class InstalledHermes(unittest.TestCase):
    def test_installed_tools_skills_and_owner_inventory(self):
        from hermes_cli.plugins import get_plugin_manager
        from tools.registry import registry
        from tools.skills_tool import skill_view, skills_list

        home = Path(os.environ["HERMES_HOME"])
        # Fixture modules must not shadow Hermes's own Python packages.
        sys.path[:] = [p for p in sys.path if Path(p).resolve() != ROOT / "test"]
        manager = get_plugin_manager()
        manager.discover_and_load()
        names = set(registry.get_tool_names_for_toolset("alpha/runtime"))
        tools = {"sk_alpha_" + t for t in ("list_skills", "load_skill", "read_skill_file", "list_skill_directory")}
        self.assertEqual(names & tools, tools, names)
        self.assertFalse(any(n.startswith("sk_beta_") for n in manager._plugin_tool_names))
        group = manager._agentpolyfill_skills_v1
        self.addCleanup(group.members["alpha"].leave)
        self.addCleanup(group.members["beta"].leave)
        config = json.loads((home / "config.yaml").read_text())
        for group in (group, manager._agentpolyfill_events_v1):
            self.assertEqual(set(group.members["alpha"].servers(config)[0]), {"alpha-docs"})
        result = registry.dispatch("sk_alpha_list_skills", {}, scope=manager.scope_key, session_id="fixture")
        listed = json.loads(result)["result"]
        catalog = skills_list()
        for owner in ("alpha", "beta"):
            skill, = manager.list_plugin_skills(owner)
            qualified = owner + ":" + skill
            self.assertTrue(skill.startswith("sk_" + owner + "_"))
            self.assertIn(qualified, listed)
            self.assertIn(qualified, catalog)
            viewed = skill_view(qualified)
            self.assertIn("sk_alpha_load_skill", viewed)
            self.assertNotIn("Private instructions from", viewed)
            log = (home / "plugins" / owner / "mcp/requests.log").read_text()
            self.assertNotIn("resources/read", log)
        for foreign in ("personal", "other-docs", "skills-decoy", "events-decoy"):
            self.assertNotIn(foreign, listed)
        print("Hermes listed four elected Skills tools and two owner-qualified native skills.", flush=True)


class Gateway(unittest.TestCase):
    def test_catalog_and_picker(self):
        from bundled_gateway import bind_runtime, runtime, runtime_env
        from harness import World
        source, key, venv, executable = runtime()
        world = World({})
        self.addCleanup(world.close)
        bind_runtime(world.hermes_home, key, venv)
        empty = world.dir / "empty-skills"
        empty.mkdir()
        binary = os.environ.get("HERMES_BIN") or shutil.which("hermes") or executable
        shim = world.dir / "gateway"
        shim.write_text("#!/bin/sh\nshift\nexec " + shlex.quote(str(binary)) + ' --run-module "$@"\n')
        shim.chmod(0o700)
        self.enterContext(patch.dict(os.environ, HERMES_SRC=str(source), HERMES_PYTHON=str(shim)))
        install(world.hermes_home, "alpha", events=True)
        world.write_config({**world.config, "plugins": {"enabled": ["alpha"],
                           "entries": {"alpha/runtime": {"allow_gateway_injection": True}}}})
        gateway = world.start(runtime_env(source, empty))
        sid = world.session()
        def catalog():
            result = gateway.request("tools.show", {"session_id": sid})
            return {tool["name"] for section in result["sections"] for tool in section["tools"]}
        enabled = catalog()
        self.assertEqual(len([n for n in enabled if n.startswith("sk_alpha_")]), 4)
        self.assertEqual(len([n for n in enabled if n.startswith("ev_alpha_")]), 6)
        for reply in ("Not now", "Turn on"):
            def answer(method, params):
                self.assertEqual(method, "clarify")
                question, = params["questions"]
                self.assertEqual(question["choices"], ["Not now", "Turn on"])
                return {"answers": {"q0": reply}}
            gateway.answer = answer
            result = gateway.request("slash.exec", {"session_id": sid, "command": "alpha-skills"})
            self.assertEqual(result["output"], "Skills for alpha is " + ("off." if reply == "Not now" else "on."))
            sid = world.session()
            names = catalog()
            self.assertEqual("sk_alpha_load_skill" in names, reply == "Turn on")
            self.assertIn("ev_alpha_get_event", names)
        self.assertEqual(world.requests(), [])


def run():
    sys.path[:0] = [str(EVENT_TEST), str(REPO / "tools/hermes")]
    from bundled_gateway import bind_runtime, runtime, runtime_env
    from gateway import clean_env
    from portable_fixture import install as portable
    source, key, venv, launcher = runtime()
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp).resolve()
        home = work / "hermes"
        (work / "home").mkdir()
        empty = work / "empty-skills"
        empty.mkdir()
        bind_runtime(home, key, venv)
        alpha = install(home, "alpha", events=True)
        install(home, "beta")
        decoy = {"type": "streamable-http", "url": "http://127.0.0.1:9/mcp"}
        portable(home, "other", {"other-docs": decoy})
        for key in ("skills", "events"):
            (alpha / "mcp/lib" / key / "mcp.json").write_text(json.dumps({
                "$schema": SCHEMA + "mcp.schema.json", "mcpServers": {key + "-decoy": decoy}}))
        (home / "config.yaml").write_text(json.dumps({"plugins": {"enabled": ["alpha", "beta", "other"]},
                                                      "mcp_servers": {"personal": {"url": decoy["url"]}}}))
        env = clean_env(work, runtime_env(source, empty))
        status = subprocess.run([os.environ.get("HERMES_BIN") or shutil.which("hermes") or launcher,
                               "--run-module", "unittest", "discover", "-k", "InstalledHermes", "-s", str(ROOT / "test"),
                               "-p", "real_bundles.py", "-v"], env=env, cwd=work, timeout=90).returncode
        if status:
            return status
        with patch.object(tempfile, "tempdir", str(work)), patch.dict(os.environ, TMPDIR=str(work)):
            tests = unittest.defaultTestLoader.loadTestsFromTestCase(Gateway)
            return 0 if unittest.TextTestRunner(verbosity=2).run(tests).wasSuccessful() else 1


if __name__ == "__main__":
    sys.exit(run())
