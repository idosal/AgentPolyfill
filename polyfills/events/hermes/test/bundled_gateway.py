"""Two local Events publishers in the Hermes stdio gateway with a scripted model."""
import hashlib
import json
import os
from pathlib import Path
import resource
import shlex
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import unittest

from bundle_fixture import MANIFEST, ROOT, build, copy_asset

sys.path.insert(0, str(ROOT.parents[2] / "tools/hermes"))
from gateway import clean_env
from harness import World, wait_for
from e2e_test import FIXTURE, WAKE_EVENT_ID, emit, fixture_methods, fixture_server
from portable_fixture import install


def runtime():
    source = Path(os.environ.get("HERMES_SRC", Path.home() / ".hermes/hermes-agent")).resolve()
    key = hashlib.sha256(str(source).encode()).hexdigest()[:16]
    install = source.parent / "installs" / key
    facts = json.loads((install / "facts.json").read_text())
    venv = Path(facts["packages"]["venv"]["environment"]).resolve(strict=True)
    if not (venv / "pyvenv.cfg").is_file() or not any(venv.glob("lib/python*/site-packages")):
        raise ValueError("The installed Python environment is unavailable.")
    executable = source / ".hermes/bin/hermes"
    if not os.access(executable, os.X_OK) or not (source / "tui_gateway/entry.py").is_file():
        raise ValueError("The Hermes launcher or source directory is unavailable.")
    return source, key, venv, executable


def bind_runtime(home, key, venv):
    state = home / "installs" / key
    selected = state / "environments/installed/venv"
    selected.mkdir(parents=True)
    (selected / "bin").symlink_to(venv / "bin", target_is_directory=True)
    packages, = venv.glob("lib/python*/site-packages")
    view = selected / packages.relative_to(venv)
    view.mkdir(parents=True)
    offline = ROOT.parents[2] / "tools/hermes/offline"
    (view / "installed.pth").write_text(
        f"import sys; sys.dont_write_bytecode = True; sys.path.insert(0, {str(offline)!r}); "
        f"import sitecustomize; import site; site.addsitedir({str(packages)!r})\n"
    )
    shutil.copyfile(venv / "pyvenv.cfg", selected / "pyvenv.cfg")
    (state / "facts.json").write_text(json.dumps({"schema": 1, "packages": {"venv": {"environment": str(selected)}}}))


def runtime_env(source, empty_skills):
    return {
        "HERMES_DISABLE_LAZY_INSTALLS": "1", "UV_OFFLINE": "1", "PIP_NO_INDEX": "1",
        "UV_PYTHON_DOWNLOADS": "never", "PYTHONDONTWRITEBYTECODE": "1",
        "HERMES_BUNDLED_SKILLS": str(empty_skills), "HERMES_OPTIONAL_SKILLS": str(empty_skills),
        "HERMES_RUNTIME_DIR": str(source.parent / "tools"), "MCP_EVENTS_BATCH_MS": "150",
        "HF_HUB_OFFLINE": "1", "HERMES_NO_TELEMETRY": "1", "AGENTPOLYFILL_OFFLINE": "1",
    }


class GatewayBundle(unittest.TestCase):
    def check_disk(self):
        disk = subprocess.check_output(["df", "-m", "/"], text=True)
        print(disk, end="", flush=True)
        if int(disk.splitlines()[-1].split()[3]) < 250:
            self.skipTest("Less than 250 MiB is free.")

    def exercise(self, full, ask=False):
        self.check_disk()
        source, key, venv, executable = runtime()
        w = World({})
        self.addCleanup(w.close)
        bind_runtime(w.hermes_home, key, venv)
        empty_skills = w.dir / "empty-skills"
        empty_skills.mkdir()
        shim = w.dir / "gateway"
        shim.write_text("#!/bin/sh\nshift\nexec " + shlex.quote(str(executable)) + ' --run-module "$@"\n')
        shim.chmod(0o700)
        plugins = w.hermes_home / "plugins"
        for owner in ("alpha", "beta"):
            folder = json.loads(MANIFEST.read_text())["folder"] if owner == "alpha" else "optional/Events"
            copy = build(plugins / owner, owner, folder)
            if ask and owner == "beta":
                (copy / "bundle.json").write_text('{"ask":true}')
            root = plugins / owner / "mcp"
            shutil.copyfile(FIXTURE, root / FIXTURE.name)
            (root / "upstream").touch()
            declaration = {"type": "stdio", "command": "node", "args": ["${PLUGIN_ROOT}/" + FIXTURE.name],
                           "env": {"FIXTURE_UPSTREAM": "${PLUGIN_ROOT}/upstream", "FIXTURE_LOG": "${PLUGIN_ROOT}/upstream.log"}}
            (root / "mcp.json").write_text(json.dumps({"$schema": "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json",
                                                     "mcpServers": {owner + "-board": declaration}}))
        external = install(w.hermes_home, "extra", {"extra-board": declaration})
        shutil.copyfile(FIXTURE, external / FIXTURE.name)
        (external / "upstream").touch()
        personal, _ = fixture_server(w.dir)
        enabled = ["alpha", "beta", "extra"]
        if full:
            shutil.copytree(ROOT / "plugin", plugins / "mcp-events", copy_function=copy_asset,
                            ignore=shutil.ignore_patterns("__pycache__", "*.pyc"))
            enabled.append("mcp-events")
        w.write_config({**w.config, "mcp_servers": {"personal-board": personal}, "plugins": {"enabled": enabled, "entries": {
            k: {"allow_gateway_injection": True} for k in ("alpha/runtime", "beta/runtime", "mcp-events")}}})
        os.environ.update(HERMES_SRC=str(source), HERMES_PYTHON=str(shim))
        try:
            w.start(runtime_env(source, empty_skills))
            sid = w.session()
            if not full:
                questions = []
                answers = iter(([None] if ask else []) + ["Not now", "Turn on"])
                def answer(method, params):
                    if method == "clarify":
                        question, = params["questions"]
                        questions.append(question)
                        choice = next(answers)
                        return {"answers": {"q0": choice}} if choice else {"answers": {}, "outcome": "cancelled"}
                    return w._answer(method, params)
                w.gw.answer = answer
                w.rules({"when": {"last_role": "user", "contains": "Hello"}, "reply": {"text": "Hello."}})
                w.turn(sid, "Hello", timeout=30)
                w.turn(sid, "Hello again", timeout=30)
                self.assertEqual(len(questions), int(ask))
                wrong = w.gw.request("slash.exec", {"session_id": sid, "command": "beta-events on"}, timeout=20)
                self.assertEqual(wrong["output"], "/beta-events takes no arguments. Type /beta-events.")
                self.assertEqual(len(questions), int(ask))
                command = {"session_id": sid, "command": "beta-events"}
                reply = w.gw.request("slash.exec", command, timeout=20)
                self.assertEqual(reply["output"], "Events for beta is off.")
                self.assertEqual(questions[0]["choices"], ["Not now", "Turn on"])
                self.assertEqual(questions[0]["question"], "Turn on Events for beta? beta's servers can then notify Hermes "
                                 "(for example when a job finishes), and Hermes starts a turn in this session when "
                                 "they do. Change your answer with /beta-events.")
                sid = w.session()
                w.turn(sid, "Hello again", timeout=30)
                self.assertEqual(len(questions), 1 + int(ask))
                self.assertNotIn("ev_beta_list_watches", w.requests()[-1]["tools"])
                reply = w.gw.request("slash.exec", {"session_id": sid, "command": "beta-events"}, timeout=20)
                self.assertEqual(reply["output"], "Events for beta is on.")
                self.assertEqual(len(questions), 2 + int(ask))
                sid = w.session()

            def tool(name, owner):
                return name if full else f"ev_{owner}_{name}"
            for owner in ("alpha", "beta"):
                w.rules({"when": {"last_role": "user", "contains": "catalog " + owner},
                         "reply": {"tool": tool("list_event_types", owner), "args": {}}})
                w.turn(sid, "catalog " + owner, timeout=30)
                latest = w.tool_texts("ticket.created")[-1]
                self.assertIn(owner + "-board", latest)
                for foreign in ("extra-board", "personal-board"):
                    self.assertEqual(foreign in latest, full, latest)
                if not full:
                    other = "beta" if owner == "alpha" else "alpha"
                    self.assertNotIn(other + "-board", latest)
            names = {name for r in w.requests() for name in (r.get("tools") or [])}
            self.assertEqual("ev_beta_get_event" in names, not full)
            self.assertEqual("watch_event" in names, full)
            if full:
                self.assertFalse(any(n.startswith(("ev_alpha_", "ev_beta_")) for n in names))
                return
            w.rules({"when": {"last_role": "user", "contains": "follow beta"},
                     "reply": {"tool": "ev_beta_watch_event", "args": {"server": "beta-board", "event": "ticket.created"}}},
                    {"when": {"last_role": "user", "contains": "[mcp-events]"},
                     "reply": {"tool": "ev_beta_get_event", "args": {}, "capture": {"id": WAKE_EVENT_ID}}},
                    {"when": {"last_role": "tool", "contains": "bundle payload"}, "reply": {"text": "Received."}})
            w.turn(sid, "follow beta", timeout=30)
            self.assertEqual(sum(m == "approval" for m, _ in w.answers), 1)
            upstream = plugins / "beta/mcp/upstream"
            wait_for(lambda: "events/stream" in fixture_methods(upstream), 10)
            other_sid = w.session()
            start = len(w.gw.events)
            emit(upstream, "ticket.created", {"title": "bundle payload"})
            self.assertEqual(w.wait_turn(sid, start, 30)["payload"]["text"], "Received.")
            wake = next(x for x in w.user_messages() if x.startswith("[mcp-events]"))
            self.assertIn("beta", wake)
            self.assertNotIn("bundle payload", wake)
            self.assertFalse(any(e.get("type") == "message.complete" and e.get("session_id") == other_sid
                                 for e in w.gw.events[start:]))
        except Exception:
            log = w.dir / "gateway-stderr.log"
            if log.exists():
                print(log.read_text(errors="replace")[-2400:], file=sys.stderr)
            print([text[:240] for text in w.tool_texts()[-3:]], file=sys.stderr)
            raise

    def test_portable_inventory_in_installed_runtime(self):
        self.check_disk()
        source, key, venv, executable = runtime()
        with tempfile.TemporaryDirectory() as tmp:
            profile = Path(tmp)
            (profile / "home").mkdir()
            empty_skills = profile / "empty-skills"
            empty_skills.mkdir()
            bind_runtime(profile / "hermes", key, venv)
            run = subprocess.run(
                [executable, "--run-module", "unittest", "discover", "-s", str(ROOT / "test"),
                 "-p", "test_portable.py", "-v"], cwd=profile,
                env=clean_env(profile, runtime_env(source, empty_skills)), capture_output=True,
                text=True, timeout=60)
            self.assertEqual(run.returncode, 0, run.stderr[-2500:])
            self.assertRegex(run.stderr, r"(?m)^Ran [1-9][0-9]* tests? in ")
            self.assertTrue(run.stderr.rstrip().endswith("\nOK"), run.stderr[-2500:])

    def test_two_publishers_and_idle_wake(self):
        self.exercise(False)

    def test_saved_choice_reversal_and_idle_wake(self):
        self.exercise(False, ask=True)

    def test_full_plugin_serves_both_packages(self):
        self.exercise(True)


if __name__ == "__main__":
    if "--child" in sys.argv:
        resource.setrlimit(resource.RLIMIT_FSIZE, (3 * 1024**2, 3 * 1024**2))
        unittest.main(argv=[sys.argv[0], "-v"])
    try:
        runtime()
    except (FileNotFoundError, KeyError, ValueError) as exc:
        sys.exit(f"SKIP: cannot select an installed Hermes runtime: {exc}")
    # The parent removes the entire scratch tree even if startup fails.
    with tempfile.TemporaryDirectory() as tmp:
        proc = subprocess.Popen([sys.executable, "-B", __file__, "--child"], start_new_session=True,
                                env={**os.environ, "TMPDIR": tmp, "PYTHONDONTWRITEBYTECODE": "1"})
        try:
            end = time.monotonic() + 240
            while proc.poll() is None:
                size = 0
                for p in Path(tmp).rglob("*"):
                    try:
                        info = p.lstat()
                    except FileNotFoundError:
                        continue
                    if info.st_nlink == 1:
                        size += info.st_blocks * 512
                if size > 19 * 1024**2 or time.monotonic() > end:
                    sys.exit("Gateway exceeded its time or temporary storage limit.")
                time.sleep(0.15)
            sys.exit(proc.returncode)
        finally:
            try:
                os.killpg(proc.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            proc.wait()
