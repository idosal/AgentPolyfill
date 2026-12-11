"""Install an owner collection from the published manifests into a throwaway Hermes profile."""
import json
from pathlib import Path
import shutil
import subprocess

ROOT = Path(__file__).resolve().parents[1]
REPO = ROOT.parents[2]
EVENT_TEST = REPO / "polyfills/events/hermes/test"
FIXTURE = ROOT.parent / "codex/test/fixture-tasks-server.mjs"
SCHEMAS = "https://agent-plugins.org/schemas/1.0.0/"

TOOL_NAMES = {"list_task_servers", "list_tasks", "start_task", "get_task", "get_task_result",
              "provide_task_input", "cancel_task"}


def install(home, name, *, events=False, settings=None, version=None):
    root = home / "plugins" / name
    mcp = root / "mcp"
    mcp.mkdir(parents=True)
    shutil.copyfile(FIXTURE, mcp / "jobs.mjs")
    server = {"type": "stdio", "command": "node", "args": ["${PLUGIN_ROOT}/jobs.mjs"],
              "env": {"FIXTURE_LOG": "${PLUGIN_ROOT}/requests"}}
    (mcp / "plugin.json").write_text(json.dumps({"name": name}))
    (mcp / "mcp.json").write_text(json.dumps({"$schema": SCHEMAS + "mcp.schema.json",
                                              "mcpServers": {name + "-jobs": server}}))
    setup = ["node", str(REPO / "examples/plugin-with-polyfill/add-polyfill.cjs"),
             "--from", str(REPO), "--plugin", str(root), "--host", "hermes"]
    for family in (("events", "tasks") if events else ("tasks",)):
        subprocess.run([*setup, family], stdout=subprocess.PIPE, text=True, check=True)
    folder = mcp / "lib/tasks"
    if settings is not None:
        (folder / "bundle.json").write_text(json.dumps(settings))
    if version is not None:
        marker = folder / "version.json"
        marker.write_text(json.dumps({**json.loads(marker.read_text()), "version": version}))
    return root
