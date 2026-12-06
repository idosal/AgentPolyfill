"""Install a portable Hermes publisher from the checkout into a temporary profile."""
import json
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[1]
REPO = ROOT.parents[2]
EVENT_TEST = REPO / "polyfills/events/hermes/test"
SCHEMA = "https://agent-plugins.org/schemas/1.0.0/"


def install(home, owner, origins, *, events=False, settings=None, version=None, servers=None):
    root = home / "plugins" / owner
    mcp = root / "mcp"
    mcp.mkdir(parents=True)
    (mcp / "plugin.json").write_text(json.dumps({"name": owner}))
    (mcp / "mcp.json").write_text(json.dumps({"$schema": SCHEMA + "mcp.schema.json", "mcpServers": servers or {}}))
    setup = ["node", str(REPO / "examples/plugin-with-polyfill/add-polyfill.cjs"), "--from", str(REPO),
             "--plugin", str(root), "--host", "hermes"]
    if events:
        subprocess.run([*setup, "events"], check=True, stdout=subprocess.DEVNULL)
    subprocess.run([*setup, "server-cards"], check=True, stdout=subprocess.DEVNULL)
    folder = mcp / "lib/server-cards"
    (folder / "bundle.json").write_text(json.dumps({"origins": origins, **(settings or {})}))
    if version:
        (folder / "version.json").write_text(json.dumps({"name": "mcp-cards-hermes", "version": version}))
    return root
