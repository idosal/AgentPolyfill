"""MCP definitions from the active Hermes profile and its installed portable packages."""
import logging
from pathlib import Path
import re
import sys
from threading import Lock
from urllib.parse import urlsplit


PROFILE = "Hermes could not read the profile config.yaml, so run hermes config check."
GRANTS = "Hermes could not read the package server grants in the profile config.yaml, so run hermes config check."
REGISTRY = "Hermes could not read its portable MCP server registry, so run hermes plugins list."
OWNERS = "Hermes could not read its portable MCP server owner registry, so run hermes plugins list."
PACKAGES = "Hermes could not read its installed plugin inventory, so run hermes plugins list."
TOO_OLD = "The MCP servers of installed Hermes packages are left out, because reading them needs Hermes 0.23.6 or newer."
MANAGED = ("Hermes could not read managed config.yaml to check package server policy, "
           "so open that file and check its encoding and YAML.")
# Independent plugin packages in the same Hermes process share stderr.
_report_lock, _reported = vars(logging.getLogger("agentpolyfill.hermes.inventory")).setdefault(
    "_once", (Lock(), set()))
READ_ERRORS = (ImportError, AttributeError, KeyError, OSError, RuntimeError, TypeError, ValueError)


class ConfigError(ValueError):
    """A configuration lookup failed before it could produce a server table."""


def warn(reason):
    with _report_lock:
        if reason not in _reported and sys.stderr is not None:
            try:
                print(reason, file=sys.stderr, flush=True)
            except (OSError, ValueError):
                return reason
            _reported.add(reason)
    return reason


class Inventory(dict):
    """The registrations and the reasons a lookup could not verify others."""
    def __init__(self, servers):
        super().__init__(servers)
        self.unavailable = {}

    def omit(self, reason, label="(package servers)"):
        warn(reason)
        previous = self.unavailable.get(label, "")
        if reason not in previous:
            self.unavailable[label] = (previous + " " + reason).strip()
        return self


def read_servers(plugin_id, granted, *, servers, **kwargs):
    from . import _servers
    allowed, skipped = _servers.read_servers(plugin_id, granted, servers=servers, **kwargs)
    skipped.update(getattr(servers, "unavailable", {}))
    return allowed, skipped


def profile_config():
    from . import _servers
    try:
        return _servers.raw_config()
    except Exception:
        raise ConfigError(warn(PROFILE)) from None


def full_grants(config, plugin_id, get_config):
    from . import _servers
    try:
        entry = ((config.get("plugins") or {}).get("entries") or {}).get(plugin_id) or {}
        stored = entry.get("settings") or {}
        granted, skip = _servers.server_limits(stored, get_config)
    except (AttributeError, TypeError, ValueError):
        raise ConfigError(warn(GRANTS)) from None
    return granted, skip, stored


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


def _declarations(manifest, home, key, owners, report):
    from hermes_cli.agent_plugins import _discover_mcp, read_agent_plugin_manifest
    from hermes_cli.plugins_manifest import portable_mcp_server_name

    root = Path(manifest.path).resolve(strict=True)
    if manifest.source == "user" and not root.is_relative_to((home / "plugins").resolve()):
        return
    if any((root / file).exists() for file in ("plugin.yaml", "plugin.yml")):
        return
    metadata, _ = read_agent_plugin_manifest(root)
    if metadata["name"] != manifest.name:
        report("plugin.json")
        return
    data = (home / "plugin-data" / manifest.data_namespace).resolve()
    if not data.is_relative_to(home):
        return
    policies = metadata.get("extensions", {}).get("com.nousresearch.hermes", {}).get("servers", {})
    diagnostics = []
    try:
        configs = _discover_mcp(root, data, diagnostics, create_data=False)
    except (OSError, ValueError, RuntimeError, AttributeError, TypeError):
        report("mcp.json")
        return
    if diagnostics or (not configs and isinstance(owners, dict) and key in owners.values()):
        report("mcp.json")
    for declared, config in configs.items():
        name = portable_mcp_server_name(key, declared)
        yield name, config, policies.get(declared, {}), root


def entries(plugin_id, config, *, owner=None):
    """Read existing registrations without invoking Hermes plugin discovery or loading plugin code."""
    native = config.get("mcp_servers")
    native = native if isinstance(native, dict) else {}
    result = Inventory(native if owner is None else {})
    if getattr(config, "read_error", None) is not None:
        result.omit(PROFILE, "(profile)")
    if "mcp_servers" in config and not isinstance(config["mcp_servers"], dict):
        result.omit("Hermes could not read the mcp_servers entry in the profile config.yaml, so run hermes config check.",
                    "(profile servers)")
    settings = config.get("plugins")
    if "plugins" in config and not isinstance(settings, dict):
        return result.omit("Hermes could not read the plugins entry in the profile config.yaml, so run hermes config check.")
    if settings and "enabled" in settings and not isinstance(settings["enabled"], (list, tuple, set, frozenset)):
        result.omit("Hermes could not read the plugins.enabled list in the profile config.yaml, so run hermes config check.")
    if not settings or not settings.get("enabled"):
        return result
    reason = PACKAGES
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
            return result.omit("Hermes could not confirm that its plugin registry belongs to the active profile, "
                               "so run hermes plugins list.")
        reason = REGISTRY
        registered = manager.get_portable_mcp_servers()
        reason = OWNERS
        owners = manager.get_portable_mcp_server_plugins()
        if not isinstance(registered, dict):
            return result.omit(REGISTRY)
        if not isinstance(owners, dict):
            result.omit(OWNERS)
        if not registered:
            if isinstance(owners, dict) and owners and (owner is None or owner[0] in owners.values()):
                result.omit(REGISTRY)
            return result
        reason = MANAGED
        try:
            managed = load_managed_config(strict=True)
        except READ_ERRORS:
            return result.omit(MANAGED)
        except Exception:
            # A failure outside the supported read errors aborts the entire lookup.
            raise ConfigError(warn(MANAGED)) from None
        if not isinstance(managed, dict):
            return result.omit(MANAGED)
        if "plugins" in managed:
            return result
        managed_servers = managed.get("mcp_servers", {})
        if not isinstance(managed_servers, dict):
            return result.omit("Hermes could not read the mcp_servers entry in managed config.yaml, so open that file.")
        reason = REGISTRY
        for name, cfg in registered.items():
            if isinstance(cfg, dict) and any(k in cfg for k in ("tool_costs", "spend_limit", "cost_unit")):
                result.pop(name, None)
        reason = PACKAGES
        packages = list(manager._plugins.items())
        package_keys = {key for key, _ in packages}
        if isinstance(owners, dict) and any(isinstance(key, str) and key not in package_keys
                                            and (owner is None or key == owner[0]) for key in owners.values()):
            result.omit(PACKAGES)
        candidates = {}
        seen = set()
        for key, loaded in packages:
            m = loaded.manifest
            identity = manifest_identity(m)
            if (not m.portable or not loaded.enabled or loaded.error or m.source not in ("user", "bundled")
                    or not plugin_listed(identity, settings["enabled"])
                    or plugin_listed(identity, settings.get("disabled"))):
                continue

            def report(file):
                if owner is not None and key != owner[0]:
                    return
                package = key if isinstance(key, str) and re.fullmatch(r"[a-zA-Z0-9._/-]{1,128}", key) else "the package"
                result.omit(f"Hermes could not confirm package server declarations in {file} for {package}, "
                            f"so open the installed package's {file}.", f"(package {package})")

            file = "plugin.json"
            try:
                for name, cfg, policy, root in _declarations(m, home, key, owners, report):
                    file = "mcp.json"
                    if name in seen:
                        candidates.pop(name, None)
                        continue
                    seen.add(name)
                    if plugin_id in identity or root == Path(__file__).resolve().parent:
                        continue
                    if owner is not None and (key, root, m.name) != owner:
                        continue
                    if not isinstance(owners, dict):
                        continue
                    registered_owner = owners.get(name)
                    if registered_owner != key:
                        if name in registered and not isinstance(registered_owner, str):
                            result.omit(OWNERS)
                        continue
                    active = registered.get(name)
                    if not isinstance(active, dict):
                        result.omit(REGISTRY)
                        continue
                    if name in native or name in managed_servers or declaration.lookup(name) is not None:
                        continue
                    if active != cfg or any(k != "trust" or v != "full" for k, v in policy.items()):
                        continue
                    if _usable_transport(cfg, root, plugin_id):
                        candidates[name] = cfg
            except (OSError, ValueError, RuntimeError, AttributeError, TypeError):
                report(file)
        result.update(candidates)
    except ConfigError:
        raise
    except READ_ERRORS as error:
        old = isinstance(error, ModuleNotFoundError) and error.name == "hermes_cli.plugin_identity"
        result.omit(TOO_OLD if old else reason)
    return result
