"""A publisher's Hermes collection installed from the checkout into a throwaway profile."""
import hashlib
import json
from pathlib import Path
import shutil
import subprocess

ROOT = Path(__file__).resolve().parents[1]
REPO = ROOT.parents[2]
EVENT_TEST = REPO / "polyfills/events/hermes/test"
SCHEMA = "https://agent-plugins.org/schemas/1.0.0/"
URI = "skill://shop/refunds/SKILL.md"


def install(home, owner, *, events=False, version=None, settings=None):
    root = home / "plugins" / owner
    mcp = root / "mcp"
    mcp.mkdir(parents=True)
    (mcp / "plugin.json").write_text(json.dumps({"name": owner, "$schema": SCHEMA + "plugin.schema.json"}))
    fixture = ROOT.parent / "core/test-fixtures/fixture-skills-server.ts"
    shutil.copyfile(fixture, mcp / fixture.name)
    text = f"---\nname: refunds\ndescription: Refund policy.\n---\n\nPrivate instructions from {owner}.\n"
    entry = {"uri": URI, "frontmatter": {"name": "refunds", "description": "Refund policy."},
             "resources": [{"uri": URI, "size": len(text.encode()), "digest": "sha256:" + hashlib.sha256(text.encode()).hexdigest()}]}
    (mcp / "scenario.json").write_text(json.dumps({"listed": [entry], "files": {URI: {"text": text}}}))
    declaration = {"type": "stdio", "command": "node", "args": ["${PLUGIN_ROOT}/" + fixture.name],
                   "env": {"FIXTURE_SCENARIO": "${PLUGIN_ROOT}/scenario.json", "FIXTURE_LOG": "${PLUGIN_ROOT}/requests.log"}}
    (mcp / "mcp.json").write_text(json.dumps({"$schema": SCHEMA + "mcp.schema.json",
                                              "mcpServers": {owner + "-docs": declaration}}))
    for family in (("events", "skills") if events else ("skills",)):
        subprocess.run(["node", str(REPO / "examples/plugin-with-polyfill/add-polyfill.cjs"), "--from", str(REPO),
                        "--plugin", str(root), "--host", "hermes", family], check=True, stdout=subprocess.DEVNULL)
    copy = mcp / "lib/skills"
    if version:
        (copy / "version.json").write_text(json.dumps({"name": "mcp-skills-hermes", "version": version}))
    if settings is not None:
        (copy / "bundle.json").write_text(json.dumps(settings))
    return root


def local_server(root):
    mcp = root / "mcp"
    return {"command": "node", "args": [str(mcp / "fixture-skills-server.ts")],
            "env": {"FIXTURE_SCENARIO": str(mcp / "scenario.json"), "FIXTURE_LOG": str(mcp / "requests.log")}}
