"""Portable packages in a temporary Hermes profile."""
import json
import shutil
import tempfile
from pathlib import Path
from unittest.mock import patch

SCHEMAS = "https://agent-plugins.org/schemas/1.0.0/"


def install(home, name, servers, policies=None):
    root = home / "plugins" / name
    root.mkdir(parents=True)
    manifest = {"$schema": SCHEMAS + "plugin.schema.json", "name": name}
    if policies:
        manifest["extensions"] = {"com.nousresearch.hermes": {"servers": policies}}
    (root / "plugin.json").write_text(json.dumps(manifest))
    (root / "mcp.json").write_text(json.dumps({"$schema": SCHEMAS + "mcp.schema.json", "mcpServers": servers}))
    return root


def check_inventory(case, plugin_id, read, fixture, exercise, env=None):
    from hermes_constants import set_hermes_home_override, reset_hermes_home_override
    from hermes_cli.plugins import get_plugin_manager

    with tempfile.TemporaryDirectory() as tmp:
        home = Path(tmp).resolve()
        token = set_hermes_home_override(home)
        case.addCleanup(reset_hermes_home_override, token)
        local = {"type": "stdio", "command": "node", "args": ["${PLUGIN_ROOT}/" + fixture.name], "env": env or {}}
        http = {"type": "streamable-http", "url": "https://server.example/mcp"}
        root = install(home, "ticket-kit", {
            "Ticket.Board": local, "remote": http, "personal": http, "off": http,
            "static-header": {**http, "headers": {"X-Key": "fixture"}},
            "upgrade": {**http, "url": "http://localhost/mcp", "headers": {"X-Key": "fixture"}},
            "denied": http, "ambiguous": http, "metered": http, "gated": http,
            "secret": {**local, "env": {"TOKEN": "${PRIVATE_TOKEN}"}},
            "escape": {**local, "args": ["./outside/server.js"]},
        }, {"metered": {"spend_limit": 1}, "gated": {"trust": "untrusted"}})
        shutil.copyfile(fixture, root / fixture.name)
        (root / "outside").symlink_to(home, target_is_directory=True)
        install(home, "other-kit", {"ambiguous": http})
        install(home, plugin_id, {"recursive": http})
        install(home, "disabled-kit", {"disabled": http})
        personal = {"url": "https://personal.example/mcp"}
        cfg = {"plugins": {"enabled": ["ticket-kit", "other-kit", plugin_id, "disabled-kit"],
                           "disabled": ["disabled-kit"]},
               "mcp_servers": {"personal": personal, "off": {"enabled": False, **personal}}}
        cf = home / "config.yaml"
        cf.write_text(json.dumps(cfg))
        manager = get_plugin_manager()
        manager.discover_and_load()
        host = manager.get_portable_mcp_servers()
        case.assertEqual(host["ticket-board"]["args"], [str(root / fixture.name)])
        with patch.object(manager, "discover_and_load", side_effect=AssertionError("discovery ran plugin code")):
            servers, skipped = read(cfg, ["ticket-board", "remote", "personal", "ambiguous", "off", "static-header", "upgrade",
                                          "metered", "gated", "secret", "escape", "recursive", "disabled"])
            expected = {"ticket-board", "remote", "personal", "static-header"}
            if plugin_id == "mcp-files":
                expected.add("upgrade")
            case.assertEqual(set(servers), expected)
            case.assertEqual(servers["personal"], personal)
            case.assertEqual(servers["ticket-board"], host["ticket-board"])
            case.assertIn("denied", skipped)
            case.assertEqual(servers["remote"], {"url": http["url"]})
            exercise(home, root)
            with patch("hermes_cli.managed_scope.load_managed_config",
                       return_value={"mcp_servers": {"ticket-board": {"enabled": False}}}):
                case.assertNotIn("ticket-board", read(cfg, None)[0])
            cf_original = (root / "mcp.json").read_text()
            changed = json.loads(cf_original)
            changed["mcpServers"]["Ticket.Board"]["args"] = ["changed.js"]
            (root / "mcp.json").write_text(json.dumps(changed))
            case.assertNotIn("ticket-board", read(cfg, None)[0])
            (root / "mcp.json").write_text(cf_original)
            cfg["plugins"]["disabled"].append("ticket-kit")
            cf.write_text(json.dumps(cfg))
            case.assertNotIn("ticket-board", read(cfg, None)[0])
            cfg["plugins"]["disabled"].remove("ticket-kit")
            cf.write_text(json.dumps(cfg))
            shutil.rmtree(root)
            case.assertNotIn("ticket-board", read(cfg, None)[0])


def check_managed_listing(case, home, listing):
    import os
    managed = home / "managed"
    managed.mkdir()
    file = managed / "config.yaml"
    reason = "Hermes could not read managed config.yaml to check package server policy, so open that file and check its encoding and YAML."
    with patch.dict(os.environ, HERMES_MANAGED_DIR=str(managed)):
        file.write_bytes(b"# caf\xe9\ndisplay: {}\n")
        case.assertIn(reason, listing())
        file.write_text("# café\ndisplay: {}\n", encoding="utf-8")
        case.assertNotIn(reason, listing())
