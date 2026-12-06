"""A Hermes collection installed by the publisher's setup command."""
from contextlib import contextmanager
import json
from pathlib import Path
import shutil
import subprocess

ROOT = Path(__file__).resolve().parents[1]
REPO = ROOT.parents[2]
SCHEMAS = "https://agent-plugins.org/schemas/1.0.0/"
FIXTURE = ROOT.parent / "codex/test/fixture-files-server.mjs"


def install(home, owner, servers, *, events=False, settings=None, version=None):
    root = home / "plugins" / owner
    portable = root / "mcp"
    portable.mkdir(parents=True)
    (portable / "plugin.json").write_text(json.dumps({"$schema": SCHEMAS + "plugin.schema.json", "name": owner}))
    (portable / "mcp.json").write_text(json.dumps({"$schema": SCHEMAS + "mcp.schema.json", "mcpServers": servers}))
    args = ["node", str(REPO / "examples/plugin-with-polyfill/add-polyfill.cjs"),
            "--from", str(REPO), "--plugin", str(root), "--host", "hermes"]
    if events:
        subprocess.run([*args, "events"], check=True, stdout=subprocess.DEVNULL)
    subprocess.run([*args, "files"], check=True, stdout=subprocess.DEVNULL)
    folder = portable / "lib/files"
    if settings is not None:
        (folder / "bundle.json").write_text(json.dumps(settings))
    if version:
        marker = folder / "version.json"
        marker.write_text(json.dumps({**json.loads(marker.read_text()), "version": version}))
    return root


@contextmanager
def fixture_server(log):
    log.touch()
    proc = subprocess.Popen([shutil.which("node"), str(FIXTURE), "--http", "0"],
                            env={"FIXTURE_LOG": str(log)}, stdout=subprocess.PIPE, text=True)
    try:
        url = proc.stdout.readline().strip()
        if not url.startswith("http://127.0.0.1:"):
            raise RuntimeError("The loopback Files fixture did not start.")
        yield {"url": url}
    finally:
        proc.kill()
        proc.wait(5)
        proc.stdout.close()
