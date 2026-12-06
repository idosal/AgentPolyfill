"""MCP definitions from the active Hermes profile and its installed portable packages."""
from pathlib import Path
from urllib.parse import urlsplit


def _local_paths(config, root):
    """Recognizable path arguments, launch paths and environment paths must stay in the package."""
    cwd = Path(config["cwd"]).resolve()
    if not cwd.is_relative_to(root):
        return False
    env = config.get("env", {})
    values = [config["command"], *config.get("args", []),
              *(v for k, v in env.items() if k not in {"PLUGIN_ROOT", "PLUGIN_DATA"})]
    for value in values:
        value = value.partition("=")[2] if value.startswith("-") and "=" in value else value
        if "${" in value or value.startswith("~"):
            return False
        if "/" in value or "\\" in value or value in (".", "..") or (cwd / value).is_symlink():
            if not (cwd / value).resolve().is_relative_to(root):
                return False
    return True


def _usable_transport(config, root, plugin_id):
    if "command" in config:
        return _local_paths(config, root)
    url = urlsplit(config["url"])
    headers = config.get("headers", {})
    if any("${" in value for value in (config["url"], *headers.values())):
        return False
    # The shared SDK permits a default-port HTTP to HTTPS upgrade on the same host.
    # Hermes strips configured headers on that change of origin. Files refuses it.
    return not (headers and url.scheme == "http" and url.port in (None, 80) and plugin_id != "mcp-files")


def _declarations(manifest, home, key):
    from hermes_cli.agent_plugins import _discover_mcp, read_agent_plugin_manifest
    from hermes_cli.plugins_manifest import portable_mcp_server_name

    root = Path(manifest.path).resolve(strict=True)
    if manifest.source == "user" and not root.is_relative_to((home / "plugins").resolve()):
        return
    if any((root / file).exists() for file in ("plugin.yaml", "plugin.yml")):
        return
    metadata, _ = read_agent_plugin_manifest(root)
    if metadata["name"] != manifest.name:
        return
    data = (home / "plugin-data" / manifest.data_namespace).resolve()
    if not data.is_relative_to(home):
        return
    policies = metadata.get("extensions", {}).get("com.nousresearch.hermes", {}).get("servers", {})
    for declared, config in _discover_mcp(root, data, [], create_data=False).items():
        name = portable_mcp_server_name(key, declared)
        yield name, config, policies.get(declared, {}), root


def entries(plugin_id, config, *, owner=None):
    """Read existing registrations without invoking Hermes plugin discovery or loading plugin code."""
    native = config.get("mcp_servers")
    native = native if isinstance(native, dict) else {}
    result = dict(native) if owner is None else {}
    settings = config.get("plugins")
    if not isinstance(settings, dict) or not settings.get("enabled"):
        return result
    try:
        from agent.safe_worker_policy import safe_worker_enabled
        from hermes_cli.managed_scope import load_managed_config
        from hermes_platform import declaration
        from hermes_cli.plugin_identity import manifest_identity, plugin_listed
        from hermes_cli.plugins import get_plugin_manager
        from hermes_constants import get_hermes_home
        from utils import env_var_enabled

        if safe_worker_enabled() or env_var_enabled("HERMES_SAFE_MODE"):
            return result
        manager = get_plugin_manager()
        home = Path(get_hermes_home()).resolve()
        if home != manager.home_path:
            return result
        registered = manager.get_portable_mcp_servers()
        owners = manager.get_portable_mcp_server_plugins()
        if not registered:
            return result
        managed = load_managed_config(strict=True)
        if "plugins" in managed:
            return result
        managed_servers = managed.get("mcp_servers", {})
        if not isinstance(managed_servers, dict):
            return result
        for name, cfg in registered.items():
            if isinstance(cfg, dict) and any(k in cfg for k in ("tool_costs", "spend_limit", "cost_unit")):
                result.pop(name, None)
        packages = list(manager._plugins.items())
        candidates = {}
        seen = set()
        for key, loaded in packages:
            m = loaded.manifest
            identity = manifest_identity(m)
            if (not m.portable or not loaded.enabled or loaded.error or m.source not in ("user", "bundled")
                    or not plugin_listed(identity, settings["enabled"])
                    or plugin_listed(identity, settings.get("disabled"))):
                continue
            try:
                for name, cfg, policy, root in _declarations(m, home, key):
                    if name in seen:
                        candidates.pop(name, None)
                        continue
                    seen.add(name)
                    if owners.get(name) != key or plugin_id in identity or root == Path(__file__).resolve().parent:
                        continue
                    if owner is not None and (key, root, m.name) != owner:
                        continue
                    active = registered.get(name)
                    if not isinstance(active, dict):
                        continue
                    if name in native or name in managed_servers or declaration.lookup(name) is not None:
                        continue
                    if active != cfg or any(k != "trust" or v != "full" for k, v in policy.items()):
                        continue
                    if _usable_transport(cfg, root, plugin_id):
                        candidates[name] = cfg
            except (OSError, ValueError, RuntimeError, AttributeError, TypeError):
                continue
        result.update(candidates)
    except (ImportError, AttributeError, KeyError, OSError, RuntimeError, TypeError, ValueError):
        # An unavailable inventory grants no package servers.
        pass
    return result
