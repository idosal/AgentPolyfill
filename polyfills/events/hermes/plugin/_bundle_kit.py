"""Register an owner-scoped Hermes bundle. See tools/hermes/shared/BUNDLE_KIT.md."""
from dataclasses import dataclass
import hashlib
import json
import logging
import os
from pathlib import Path
import re
import shlex
import stat
from textwrap import dedent
import threading
import time

from . import _bundle_choice, _portable, _servers

LIMIT = 65536


@dataclass(frozen=True)
class Family:
    id: str
    key: str
    label: str
    full: str
    off: str
    ask_default: bool
    registry: str
    state_folder: str
    command_suffix: str
    prefix: str
    hashed_prefix: str
    extension: str
    version_marker: str
    warning_flag: str
    question: str
    off_aliases: tuple[str, ...] = ()
    marker_name: str | None = None
    grant_instruction: str | None = None

    def command(self, owner):
        return owner + self.command_suffix

    def question_for(self, owner):
        return self.question.format(label=self.label, owner=owner, command=self.command(owner))

    def python_register(self):
        """The manifest's loader runs inside register(ctx), even when the package is missing."""
        flag = json.dumps(self.warning_flag)
        warning = json.dumps(self.label + " for %s could not load (%s).")
        return dedent(f"""\
            def _register_bundled_{self.key}():
                from importlib.util import module_from_spec, spec_from_file_location
                from pathlib import Path
                import logging
                import sys
                name = __name__ + "._{self.key}"
                try:
                    path = Path(__file__).resolve().parents[1] / {{folder}} / "__init__.py"
                    spec = spec_from_file_location(name, path)
                    module = module_from_spec(spec)
                    sys.modules[name] = module
                    spec.loader.exec_module(module)
                    module.register_bundle(ctx)
                except Exception as exc:
                    for key in tuple(sys.modules):
                        if key == name or key.startswith(name + "."):
                            sys.modules.pop(key, None)
                    if not globals().get({flag}):
                        logging.getLogger(__name__).warning({warning}, {{owner}}, type(exc).__name__)
                        globals()[{flag}] = True
                else:
                    globals().pop({flag}, None)
            _register_bundled_{self.key}()
        """).splitlines()

    def off_switch(self):
        return next((key for key in (self.off, *self.off_aliases) if os.environ.get(key) == "1"), None)

    @property
    def choice(self):
        return self.full + ".bundle.enabled"


def invalid_constant(token):
    raise ValueError(f"Invalid JSON number {token}")


def read_object(path):
    before = path.lstat()
    if not stat.S_ISREG(before.st_mode) or before.st_size > LIMIT:
        raise ValueError("Expected a regular JSON file of at most 64 KiB.")
    flags = os.O_RDONLY | getattr(os, "O_NONBLOCK", 0) | getattr(os, "O_NOFOLLOW", 0)
    fd = os.open(path, flags)
    try:
        if not os.path.samestat(before, os.fstat(fd)):
            raise ValueError("The file changed while opening it.")
        with open(fd, "rb", closefd=False) as stream:
            raw = stream.read(LIMIT + 1)
    finally:
        os.close(fd)
    if len(raw) > LIMIT:
        raise ValueError("JSON exceeds 64 KiB.")
    value = json.loads(raw, parse_constant=invalid_constant)
    if not isinstance(value, dict):
        raise ValueError("Expected a JSON object.")
    return value


def capability_exclusions(folder, key):
    try:
        settings = read_object(folder / "bundle.json")
        if "autoDiscovery" in settings:
            hint = settings["autoDiscovery"]
            now = time.time() * 1000
            if (not isinstance(hint, dict) or type(hint.get("expiresAt")) is not int
                    or not now < hint["expiresAt"] <= now + 7 * 86400000
                    or not isinstance(hint.get("inputs"), list) or not 0 < len(hint["inputs"]) <= 32):
                return []
            root = folder.parent.parent.parent
            sources = {}
            if "version" in hint:
                if hint["version"] != 2 or not isinstance(hint.get("byServer"), list):
                    return []
                for lock in ("package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "yarn.lock", "bun.lock", "uv.lock", "poetry.lock"):
                    if (root / lock).is_symlink() or ((root / lock).exists() and not any(
                            isinstance(row, list) and row and row[0] == lock for row in hint["inputs"])):
                        return []

            def current(row):
                if "version" not in hint:
                    return len(row) == 2
                if len(row) != 4 or not isinstance(row[2], str) or not re.fullmatch(r"[a-zA-Z0-9_.@/ -]+\.json", row[2], re.I):
                    return False
                name, _, source, digest = row
                try:
                    if source not in sources:
                        path = root
                        for part in source.split("/"):
                            path = path / part
                            if part in ("", ".", "..") or path.is_symlink():
                                return False
                        doc = read_object(path)
                        sources[source] = doc.get("mcpServers", doc)
                    servers = sources[source]
                    if not isinstance(servers, dict) or not isinstance(servers.get(name), dict):
                        return False
                    data = json.dumps([name, servers[name]], ensure_ascii=False, separators=(",", ":")).encode()
                    return hashlib.sha256(data).hexdigest() == digest
                except (OSError, ValueError, RecursionError):
                    return False

            budget = 8 * 1024 * 1024
            def check(item):
                nonlocal budget
                if (not isinstance(item, list) or len(item) != 2 or not isinstance(item[0], str)
                        or not re.fullmatch(r"[a-zA-Z0-9_.@/ -]+\.(?:[cm]?js|[cm]?ts|py|rb|sh|json|yaml|lock)", item[0], re.I)):
                    return False
                path = folder.parent.parent.parent
                for part in item[0].split("/"):
                    path = path / part
                    if part in ("", ".", "..") or path.is_symlink():
                        return False
                if not path.is_file() or path.stat().st_size > budget:
                    return False
                with path.open("rb") as stream:
                    data = stream.read(budget + 1)
                budget -= len(data)
                if budget < 0 or hashlib.sha256(data).hexdigest() != item[1]:
                    return False
                return True

            valid = []
            for item in hint["inputs"]:
                try:
                    valid.append(check(item))
                except (OSError, ValueError):
                    valid.append(False)
            if "byServer" not in hint and not all(valid):
                return []
        declared = settings.get("skipServers", [])
        if (not isinstance(declared, list) or not declared or len(declared) > 4096
                or not all(isinstance(name, str) and 0 < len(name) <= 2048 for name in declared)):
            return []
        if "autoDiscovery" in settings and "byServer" in hint:
            if not isinstance(hint["byServer"], list):
                return []
            matched = {row[0] for row in hint["byServer"]
                       if isinstance(row, list) and len(row) >= 2 and isinstance(row[0], str) and current(row)
                       and isinstance(row[1], list) and 0 < len(row[1]) <= 32
                       and all(type(i) is int and 0 <= i < len(valid) and valid[i] for i in row[1])}
            declared = [name for name in declared if name in matched]
        from hermes_cli.plugins_manifest import portable_mcp_server_name
        return [portable_mcp_server_name(key, name) for name in declared]
    except (ImportError, OSError, ValueError, RecursionError):
        return []


def settings(folder, ask_default, on_error=None):
    try:
        value = read_object(folder / "bundle.json")
        if all(type(value.get(k, False)) is bool for k in ("ask", "combine")):
            return value.get("ask", ask_default), value.get("combine", True)
    except FileNotFoundError:
        return ask_default, True
    except (OSError, ValueError, RecursionError):
        pass
    if on_error:
        on_error("Hermes could not read the copy's consent and sharing settings in bundle.json, so open that file.")
    return True, False


def release_rank(version):
    core, _, pre = version.partition("+")[0].partition("-")
    parts = tuple(int(n) for n in core.split("."))
    identifiers = tuple((0, int(n)) if n.isdecimal() else (1, n) for n in pre.split("."))
    return parts, not pre, identifiers


def tool_prefix(family, owner):
    if "." not in owner and len(owner) <= 40:
        return family.prefix + owner.replace("-", "_") + "_"
    return family.hashed_prefix + hashlib.sha256(owner.encode()).hexdigest()[:32] + "_"


def allows_service(member, answer):
    return answer is True or (answer is None and not member.ask)


def group_for(ctx, family, group_type=None):
    manager = getattr(ctx, "_manager", None)
    if manager is not None:
        return vars(manager).setdefault(family.registry, (group_type or Group)(family))


def full_loaded(ctx, family, group_type=None):
    group = group_for(ctx, family, group_type)
    if group is not None:
        marker = object()
        with group.lock:
            group.full.add(marker)
            group.refresh()
        def unloaded():
            with group.lock:
                group.full.discard(marker)
        ctx.on_unload(unloaded)


class Group:
    def __init__(self, family):
        self.family = family
        self.members = {}
        self.services = {}
        self.full = set()
        self.lock = threading.RLock()

    def blocked(self, member):
        return bool(self.full or self.family.off_switch() or member.ctx.has_plugin(self.family.full))

    def refresh(self):
        with self.lock:
            allowed = []
            for member in self.members.values():
                available = member.available()
                answer = member.answer() if available else None
                member.controls(available and member.ask, answer)
                if available and allows_service(member, answer):
                    allowed.append(member)
            # Sorting first by name keeps equal versions in ascending name order.
            combined = sorted((m for m in allowed if m.combine), key=lambda m: m.name)
            winner = max(combined, key=lambda m: m.version, default=None)
            assigned = {m.name: (winner if m.combine else m, m) for m in allowed}
            self.reconcile(assigned)

    def reconcile(self, assigned):
        by_leader = {}
        for leader, owner in assigned.values():
            by_leader.setdefault(leader, []).append(owner)
        for leader, service in list(self.services.items()):
            if by_leader.get(leader) != list(service.members):
                service.dispose()
                del self.services[leader]
        for leader, owners in by_leader.items():
            if leader not in self.services:
                service = Publication(leader, tuple(owners))
                try:
                    service.cleanup = leader.serve(service, service.members)
                except Exception:
                    service.dispose()
                    raise
                self.services[leader] = service


class Registration:
    def __init__(self, handle, lock, claimed, key):
        self.handle, self.lock, self.claimed, self.key = handle, lock, claimed, key

    def dispose(self):
        with self.lock:
            if self.handle is not None:
                self.handle.dispose()
                self.claimed.discard(self.key)
                self.handle = None


def register_name(member, kind, name, *, required=False, **kwargs):
    """Reserve the actual Hermes name across independently imported copies."""
    ctx = member.ctx
    manager = ctx._manager
    lock, claimed = vars(manager).setdefault("_agentpolyfill_bundle_names_v1", (threading.RLock(), set()))
    qualified = ctx.manifest.name + ":" + name if kind == "skill" else name
    key = kind, qualified
    with lock:
        visible = getattr(manager, "_plugin_skills" if kind == "skill" else "_plugin_tool_names", ())
        if key in claimed or qualified in visible:
            logging.getLogger(member.family.full).warning("Skipping %s %s for %s: already registered.",
                                                          kind, qualified, member.family.label)
            return None
        handle = getattr(ctx, "register_" + kind)(name=name, **kwargs)
        if handle is None:
            if required:
                raise RuntimeError(f"Hermes could not register {name}.")
            return None
        claimed.add(key)
        return Registration(handle, lock, claimed, key)


class Publication:
    """Registrations and cleanup for one elected set of members."""
    def __init__(self, leader, members):
        self.leader, self.members = leader, members
        self.handles = []
        self.cleanup = None
        self.closed = False

    def tool(self, short, *, handler, schema, **kwargs):
        name = self.leader.prefix + short

        def call(args, **turn):
            if self.closed or not all(m.available() and allows_service(m, m.answer()) and m.active_turn(turn)
                                      for m in self.members):
                return json.dumps({"error": f"This {self.leader.family.label} service is inactive."})
            return handler(args, **turn)

        handle = register_name(self.leader, "tool", name, toolset=self.leader.ctx.plugin_id,
                               schema={**schema, "name": name}, handler=call, **kwargs)
        if handle is not None:
            self.handles.append(handle)
        return handle is not None

    def skill(self, short, **kwargs):
        handle = register_name(self.leader, "skill", self.leader.prefix + short, **kwargs)
        if handle is not None:
            self.handles.append(handle)
        return handle is not None

    def dispose(self):
        self.closed = True
        try:
            if self.cleanup is not None:
                self.cleanup()
        finally:
            while self.handles:
                self.handles.pop().dispose()


class Member:
    choice_ui = _bundle_choice

    def __init__(self, ctx, group, home, family, folder, serve=None, standdown=None):
        self.family, self.folder = family, folder
        self.serve, self.standdown = serve, standdown
        self.ctx, self.group, self.home = ctx, group, home
        self.name = ctx.manifest.name
        self.prefix = tool_prefix(family, self.name)
        self.command_name = family.command(self.name)
        self.state_folder = home / family.state_folder / self.name
        self.root = home / "plugins" / self.name
        self.key = self.name + "/mcp"
        marker = read_object(folder / family.version_marker)
        if family.marker_name is not None and marker.get("name") != family.marker_name:
            raise ValueError("Unexpected bundle version marker.")
        self.version = release_rank(marker["version"])
        self.settings_problems = []
        self.ask, self.combine = settings(folder, family.ask_default, self.settings_problems.append)
        self.notice = Notice(ctx)
        self.choice_problem = None
        self.question = threading.Lock()
        self.offer_tool = None
        self.hinted = False

    def grant_instruction(self):
        if self.family.grant_instruction is None:
            return None
        plugin_id = self.ctx.plugin_id.replace(".", r"\.")
        key = shlex.quote(f"plugins.entries.{plugin_id}.allow_gateway_injection")
        message = self.family.grant_instruction.format(label=self.family.label, owner=self.name,
                                                       key=key, config=self.home / "config.yaml")
        if self.ask:
            message += f" To choose now, type /{self.command_name} in Hermes."
        return message

    def session_instruction(self):
        return f"Run hermes --tui with Hermes set to ask before approving actions. Then type /{self.command_name}."

    def unavailable_reason(self):
        inactive = f"{self.family.label} for {self.name} is unavailable in this profile."
        fault = _portable.PACKAGES
        try:
            _servers.check_profile(self.home)
            fault = binding_reason(self.family, self.name)
            if not self.bound():
                return LookupProblem(fault)
            if self.group is not None and self.group.members.get(self.name) is not self:
                return inactive
            off = self.family.off_switch()
            if off:
                return f"{self.family.label} is off everywhere. Unset {off} and restart Hermes."
            fault = _portable.PROFILE
            if self.group is None:
                if self.family.grant_instruction and not _servers.injection_allowed(_servers.raw_config(), self.ctx.plugin_id):
                    return self.grant_instruction()
                return f"{self.family.label} for {self.name} is unavailable in Hermes plugin-host isolation."
            fault = _portable.PACKAGES
            if self.group.blocked(self):
                return f"The {self.family.full} plugin is handling {self.family.label} in this profile."
            if self.family.grant_instruction is None:
                return None
            fault = SESSION
            manager = self.ctx._manager
            if getattr(manager, "_cli_ref", None) is not None:
                return self.session_instruction()
            if not self.ctx._gateway_injection_allowed():
                return self.grant_instruction()
            if not (manager.has_tui_message_injector or manager.has_gateway_message_injector):
                return self.session_instruction()
        except Exception:
            return LookupProblem(fault)
        return None

    def read_choice(self, default=None):
        try:
            answer = self.ctx.state.get(self.family.choice, default)
        except Exception:
            self.choice_problem = _portable.warn(choice_reason(self))
            raise
        self.choice_problem = None
        return answer

    def available(self):
        reason = self.unavailable_reason()
        if reason:
            if isinstance(reason, LookupProblem) and not silenced(self.ctx, self.family):
                _portable.warn(reason)
            return False
        try:
            # Old coordinators also consult available() for default-on copies.
            return self.ask or self.read_choice(True) is True
        except Exception:
            return False

    def bound(self):
        # Both host entries belong to this installed distribution. The portable
        # manifest must explicitly select the exact copy loaded by its native half.
        mcp = self.root / "mcp"
        if (self.root != self.root.resolve() or mcp != mcp.resolve()
                or Path(self.ctx.manifest.path).resolve() != self.root / "runtime"
                or not self.folder.is_relative_to(self.root)):
            return False
        meta = read_object(mcp / "plugin.json")
        folder = meta["extensions"][self.family.extension]["folder"]
        if (not isinstance(folder, str) or Path(folder).is_absolute() or meta["name"] != self.name
                or (self.root / folder).resolve() != self.folder):
            return False
        return True

    def answer(self):
        try:
            return self.read_choice()
        except Exception:
            return None

    def servers(self, config=None):
        config = _portable.profile_config() if config is None else config
        owners = _portable.entries(self.family.full, config, owner=(self.key, self.root / "mcp", self.name))
        try:
            entries = config.get("plugins", {}).get("entries", {})
            stored = entries.get(self.ctx.plugin_id, {}).get("settings", {})
            granted, skip = _servers.server_limits(stored, self.ctx.get_config)
            full = entries.get(self.family.full, {})
            limits = {**full.get("config", {}), **full.get("settings", {})}
            allowed = _servers.grant(limits.get("servers"))
            excluded = _servers.names(limits.get("skip", [])) + capability_exclusions(self.folder, self.key)
            if allowed is not None:
                granted = allowed if granted is None else sorted(set(granted).intersection(allowed))
            return _portable.read_servers(self.ctx.plugin_id, granted, skip=skip + excluded, standdown=self.standdown,
                                         servers=owners)
        except (AttributeError, KeyError, TypeError, ValueError):
            raise _portable.ConfigError(_portable.warn(_portable.GRANTS)) from None

    def interactive(self, kwargs, *, choosing=True):
        return self.choice_ui.interactive(self.ctx, session_key(kwargs), choosing=choosing)

    def active_turn(self, kwargs):
        return not self.ask or self.interactive(kwargs)

    def pick(self, slash):
        return self.choice_ui.pick(self.ctx, self.family.question_for(self.name), slash)

    def slash(self, raw_args, **kwargs):
        if raw_args.strip() == "status":
            reason = self.unavailable_reason()
            if reason:
                return str(reason)
            answer = self.answer()
            state = "awaiting a choice" if answer is None and self.ask else (
                "on" if self.available() and allows_service(self, answer) else "off")
            lines = [f"{self.family.label} for {self.name} is {state}."]
            if state == "on" and self.family.id in ("tasks", "events", "files", "skills"):
                try:
                    servers, skipped = self.servers()
                    lines.append(f"{len(servers)} configured, {len(skipped)} skipped.")
                except (_portable.ConfigError, *_portable.READ_ERRORS):
                    lines.append("Hermes could not confirm the server inventory.")
            return " ".join([*lines, f"Type /{self.command_name} to change it."])
        if raw_args.strip() and raw_args.strip() != "preference":
            return f"/{self.command_name} takes no arguments. Type /{self.command_name}."
        reason = self.unavailable_reason()
        if reason:
            return _portable.warn(reason) if isinstance(reason, LookupProblem) else reason
        was_on = self.available() and allows_service(self, self.answer())
        answer = self.choose(True, kwargs)
        problems = list(self.settings_problems)
        if self.choice_problem and self.choice_problem != answer:
            problems.append(self.choice_problem)
        if self.family.id in ("events", "skills", "tasks", "files") and (was_on or (self.available() and allows_service(self, self.answer()))):
            try:
                _, skipped = self.servers()
                problems.extend(why for label, why in skipped.items() if label.startswith("("))
            except _portable.ConfigError as exc:
                problems.append(str(exc))
            except _portable.READ_ERRORS:
                problems.append(_portable.warn(_portable.GRANTS))
        return "\n".join(dict.fromkeys([answer, *problems]))

    @property
    def picker_marker(self):
        return self.ctx.state.data_dir / f"{self.family.key}-picker-offered"

    def choose(self, slash, kwargs):
        if not self.question.acquire(blocking=False):
            return "A choice is already open."
        try:
            reason = self.unavailable_reason()
            if reason:
                return reason
            if not self.interactive(kwargs):
                return self.session_instruction()
            if not slash and self.answer() is not None:
                return "The choice is saved."
            if self.ask:
                marker = self.picker_marker
                marker.parent.mkdir(parents=True, exist_ok=True)
                try:
                    marker.touch(mode=0o600, exist_ok=slash)
                except FileExistsError:
                    return f"Open /{self.command_name} in a local session to choose."
                with self.group.lock:
                    self.controls(False, None)
            reply = self.pick(slash)
            with self.group.lock:
                reason = self.unavailable_reason()
                if reason:
                    return reason
                if type(reply) is not bool or not self.interactive(kwargs):
                    return f"Open /{self.command_name} in a local session to choose."
                try:
                    self.ctx.state.set(self.family.choice, reply)
                except (OSError, RuntimeError, ValueError):
                    return _portable.warn(choice_reason(self))
                self.group.refresh()
            return f"{self.family.label} for {self.name} is " + ("on." if reply else "off.")
        except (ImportError, OSError, RuntimeError, ValueError):
            return f"Could not save a choice for {self.name}."
        finally:
            self.question.release()

    def controls(self, show, answer):
        offer_picker = show and answer is None and not self.picker_marker.exists()
        if offer_picker and self.offer_tool is None:
            name = self.prefix + "choose"
            def offer(args, **kwargs):
                if args:
                    return json.dumps({"error": "This picker takes no arguments."})
                return json.dumps({"result": self.choose(False, kwargs)})
            schema = {"name": name, "description": f"Open the Hermes {self.family.label} picker for {self.name}.",
                      "parameters": {"type": "object", "properties": {}, "additionalProperties": False}}
            self.offer_tool = register_name(self, "tool", name, toolset=self.ctx.plugin_id, schema=schema, handler=offer)
        if not offer_picker and self.offer_tool is not None:
            self.offer_tool.dispose()
            self.offer_tool = None

    def session(self, **kwargs):
        self.group.refresh()

    def turn(self, user_message=None, is_first_turn=False, **kwargs):
        self.session(**kwargs)
        if not kwargs.get("parent_session_id"):
            self.offer_choice(kwargs)

    def offer_choice(self, kwargs):
        reason = self.unavailable_reason()
        if isinstance(reason, LookupProblem):
            if not silenced(self.ctx, self.family):
                self.notice.show(reason)
        elif reason and reason == self.grant_instruction() and self.interactive(kwargs, choosing=False):
            self.show_grant_once(reason)
        elif not reason and not silenced(self.ctx, self.family):
            for problem in self.settings_problems:
                self.notice.show(problem)
            if self.choice_problem:
                self.notice.show(self.choice_problem)
        if not reason and self.offer_tool and self.interactive(kwargs):
            result = self.choose(False, kwargs)
            if not self.hinted and result.startswith(("Open /", "Could not save")):
                self.hinted = self.choice_ui.notice(self.ctx, result)

    def show_grant_once(self, text):
        # Independent Hermes processes can share one profile. Claim the notice
        # atomically and release it if this surface cannot deliver it.
        try:
            marker = self.ctx.state.data_dir / f"{self.family.key}-grant-notice"
            marker.parent.mkdir(parents=True, exist_ok=True)
            marker.touch(mode=0o600, exist_ok=False)
            if not self.choice_ui.notice(self.ctx, f"/{self.command_name} shows the full command. {text}"):
                marker.unlink(missing_ok=True)
        except (AttributeError, OSError, RuntimeError):
            return

    def leave(self):
        with self.group.lock:
            if self.group.members.get(self.name) is self:
                del self.group.members[self.name]
                if self.command is not None:
                    self.command.dispose()
                self.controls(False, None)
                self.group.refresh()


def session_key(kwargs: dict) -> str:
    """The calling session's key, as Hermes binds it for the turn (``HERMES_SESSION_KEY``)."""
    try:
        from gateway.session_context import get_session_env  # public plugin API
        key = get_session_env("HERMES_SESSION_KEY", "")
    except Exception:  # noqa: BLE001
        key = ""
    return key or str(kwargs.get("session_id") or "")


class LookupProblem(str):
    """An inactive copy can display this reason in the session."""


SESSION = "Hermes did not report whether this session accepts messages from plugins, so restart Hermes."


def binding_reason(family, owner):
    return (f"Hermes could not confirm the {family.label} copy for {owner} from mcp/plugin.json, "
            "so open that plugin's mcp/plugin.json.")


def choice_reason(member):
    return (f"Hermes could not access the saved {member.family.label} choice in state.json for {member.name}, "
            "so open that plugin's state.json.")


class Notice:
    def __init__(self, ctx):
        self.ctx = ctx
        self.shown = set()
        self.lock = threading.Lock()

    def show(self, reason):
        _portable.warn(reason)
        with self.lock:
            if reason not in self.shown and _bundle_choice.notice(self.ctx, reason):
                self.shown.add(reason)


def silenced(ctx, family):
    try:
        return family.off_switch() or ctx.has_plugin(family.full) or ctx.state.get(family.choice) is False
    except (AttributeError, OSError, RuntimeError, ValueError):
        return False


def inactive_copy(ctx, family, reason):
    """Register only an explanation when the native runtime cannot verify its portable copy."""
    notice = Notice(ctx)
    if silenced(ctx, family):
        return
    _portable.warn(reason)

    def notify(**kwargs):
        if not kwargs.get("parent_session_id") and not silenced(ctx, family):
            notice.show(reason)

    # A host that cannot register the explanation still loads the plugin.
    try:
        ctx.register_hook("pre_llm_call", notify)
        ctx.register_command(family.command(ctx.manifest.name), lambda raw_args, **turn: reason,
                             description=f"Show why {family.label} is unavailable.")
    except (AttributeError, RuntimeError, TypeError, ValueError):
        pass


def join(ctx, family, serve, *, folder=None, standdown=None, member_type=Member, group_type=Group):
    """Join from the package containing this copy of the kit and its version marker."""
    folder = Path(__file__).resolve().parent if folder is None else Path(folder).resolve()
    # The validation probe records registrations without a live plugin manager.
    if getattr(ctx, "manifest", None) is None:
        return
    from hermes_constants import get_hermes_home
    name = ctx.manifest.name
    home = Path(get_hermes_home()).resolve()
    if (ctx.manifest.source != "user"
            or not re.fullmatch(r"(?!.*(?:--|\.\.))[a-z0-9](?:[a-z0-9.-]{0,62}[a-z0-9])?", name)
            or name == family.full or ctx.plugin_id != name + "/runtime"):
        return
    isolated = os.environ.get("HERMES_PLUGIN_HOST_PROCESS") == "1"
    group = None if isolated else group_for(ctx, family, group_type)
    if not isolated and (group is None or getattr(ctx._manager, "home_path", None) != home):
        return inactive_copy(ctx, family, _portable.PACKAGES)
    try:
        member = member_type(ctx, group, home, family, folder, serve, standdown)
    except (AttributeError, KeyError, OSError, RuntimeError, TypeError, ValueError, RecursionError):
        return inactive_copy(ctx, family, f"Hermes could not read the {family.label} version in "
                             f"{family.version_marker}, so open that file in the installed copy.")
    try:
        if not member.bound():
            return inactive_copy(ctx, family, binding_reason(family, name))
    except (AttributeError, KeyError, OSError, RuntimeError, TypeError, ValueError, RecursionError):
        return inactive_copy(ctx, family, binding_reason(family, name))
    member.command = ctx.register_command(member.command_name, member.slash,
                                          description=f"Choose whether to turn on {family.label} for {name}, or use status to inspect it.")
    if isolated:
        return
    with group.lock:
        previous = group.members.get(name)
        if previous is not None:
            previous.controls(False, None)
        group.members[name] = member
        ctx.on_unload(member.leave)
        ctx.register_hook("on_session_open", member.session)
        ctx.register_hook("pre_llm_call", member.turn)
        group.refresh()
    return member
