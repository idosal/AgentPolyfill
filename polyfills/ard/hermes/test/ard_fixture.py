"""Install Hermes publisher fixtures with the setup command from this checkout."""
import json
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[1]
REPO = ROOT.parents[2]
EVENT_TEST = REPO / "polyfills/events/hermes/test"


def install(home, owner, settings, *, events=False, version=None, servers=None):
    root = home / "plugins" / owner
    mcp = root / "mcp"
    mcp.mkdir(parents=True)
    (mcp / "plugin.json").write_text(json.dumps({"name": owner}))
    (mcp / "mcp.json").write_text(json.dumps({
        "$schema": "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json", "mcpServers": servers or {}}))
    setup = ["node", str(REPO / "examples/plugin-with-polyfill/add-polyfill.cjs"), "--from", str(REPO),
             "--plugin", str(root), "--host", "hermes"]
    for family in (["events", "ard"] if events else ["ard"]):
        subprocess.run([*setup, family], check=True, stdout=subprocess.DEVNULL)
    folder = mcp / "lib/ard"
    (folder / "bundle.json").write_text(json.dumps(settings))
    if version:
        (folder / "version.json").write_text(json.dumps({"name": "mcp-ard-hermes", "version": version}))
    return root
