"""Profile-local registration, election and ownership of bundled Events services."""
import hashlib
import json
import os
from pathlib import Path
import re
import shlex
import stat
import threading

from . import HERE, Runtime, WORDS, WAKE_PREFIX, _choice, _helper, _portable, _servers, _session_key, approval, standdown

REGISTRY = "_agentpolyfill_events_v1"
CHOICE = "mcp-events.bundle.enabled"
LIMIT = 65536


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


def settings(folder):
    try:
        value = read_object(folder / "bundle.json")
        if all(type(value.get(k, False)) is bool for k in ("ask", "combine")):
            return value.get("ask", False), value.get("combine", True)
    except FileNotFoundError:
        return False, True
    except (OSError, ValueError, RecursionError):
        pass
    return True, False


def release_rank(version):
    core, _, pre = version.partition("+")[0].partition("-")
    parts = tuple(int(n) for n in core.split("."))
    identifiers = tuple((0, int(n)) if n.isdecimal() else (1, n) for n in pre.split("."))
    return parts, not pre, identifiers


def tool_prefix(owner):
    if "." not in owner and len(owner) <= 40:
        return "ev_" + owner.replace("-", "_") + "_"
    return "evx_" + hashlib.sha256(owner.encode()).hexdigest()[:32] + "_"


def allows_service(member, answer):
    return answer is True or (answer is None and not member.ask)


def group_for(ctx):
    manager = getattr(ctx, "_manager", None)
    if manager is not None:
        return vars(manager).setdefault(REGISTRY, Group())


def full_loaded(ctx):
    group = group_for(ctx)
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
    def __init__(self):
        self.members = {}
        self.services = {}
        self.full = set()
        self.lock = threading.RLock()

    def blocked(self, member):
        return bool(self.full or os.environ.get("MCP_EVENTS_OFF") == "1" or member.ctx.has_plugin("mcp-events"))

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
            resume = set()
            for name, service in list(self.services.items()):
                if assigned.get(name) != (service.leader, service.owner):
                    if name in assigned and service.helper is not None:
                        resume.add(name)
                    service.stop(withdrawn=name not in assigned)
                    del self.services[name]
            for name, (leader, owner) in assigned.items():
                if name not in self.services:
                    service = leader.service(owner)
                    try:
                        service.publish()
                    except Exception:
                        service.stop()
                        raise
                    self.services[name] = service
                    if name in resume and service.has_saved_watches():
                        _helper.spawn(service.ensure)


class Member:
    def __init__(self, ctx, group, home):
        self.ctx, self.group, self.home = ctx, group, home
        self.name = ctx.manifest.name
        self.prefix = tool_prefix(self.name)
        self.root = home / "plugins" / self.name
        self.key = self.name + "/mcp"
        self.version = release_rank(WORDS["version"])
        self.ask, self.combine = settings(HERE)
        self.question = threading.Lock()
        self.offer_tool = None
        self.hinted = False

    def grant_instruction(self):
        plugin_id = self.ctx.plugin_id.replace(".", r"\.")
        key = shlex.quote(f"plugins.entries.{plugin_id}.allow_gateway_injection")
        message = (f"To allow Events for {self.name}, run `hermes config set {key} true` "
                   f"in a terminal using this Hermes profile ({self.home / 'config.yaml'}).")
        if self.ask:
            message += f" To choose now, type /{self.name}-events in Hermes."
        return message

    def session_instruction(self):
        return f"Run hermes --tui with Hermes set to ask before approving actions. Then type /{self.name}-events."

    def unavailable_reason(self):
        inactive = f"Events for {self.name} is unavailable in this profile."
        try:
            _servers.check_profile(self.home)
            if not self.bound() or (self.group is not None and self.group.members.get(self.name) is not self):
                return inactive
            if os.environ.get("MCP_EVENTS_OFF") == "1":
                return "Events is off everywhere. Unset MCP_EVENTS_OFF and restart Hermes."
            if self.group is None:
                if not _servers.injection_allowed(_servers.raw_config(), self.ctx.plugin_id):
                    return self.grant_instruction()
                return f"Events for {self.name} is unavailable in Hermes plugin-host isolation."
            if self.group.blocked(self):
                return "The mcp-events plugin is handling Events in this profile."
            manager = self.ctx._manager
            if getattr(manager, "_cli_ref", None) is not None:
                return self.session_instruction()
            if not self.ctx._gateway_injection_allowed():
                return self.grant_instruction()
            if not (manager.has_tui_message_injector or manager.has_gateway_message_injector):
                return self.session_instruction()
        except Exception:
            return inactive
        return None

    def available(self):
        if self.unavailable_reason():
            return False
        try:
            # Old coordinators also consult available() for default-on copies.
            return self.ask or self.ctx.state.get(CHOICE, True) is True
        except Exception:
            return False

    def bound(self):
        # Both host entries belong to this installed distribution. The portable
        # manifest must explicitly select the exact copy loaded by its native half.
        mcp = self.root / "mcp"
        if (self.root != self.root.resolve() or mcp != mcp.resolve()
                or Path(self.ctx.manifest.path).resolve() != self.root / "runtime"
                or not HERE.is_relative_to(self.root)):
            return False
        meta = read_object(mcp / "plugin.json")
        folder = meta["extensions"]["org.agentpolyfill.events"]["folder"]
        if (not isinstance(folder, str) or Path(folder).is_absolute() or meta["name"] != self.name
                or (self.root / folder).resolve() != HERE):
            return False
        return True

    def answer(self):
        try:
            return self.ctx.state.get(CHOICE)
        except Exception:
            return None

    def servers(self, config=None):
        config = _servers.raw_config() if config is None else config
        owners = _portable.entries("mcp-events", config, owner=(self.key, self.root / "mcp", self.name))
        entries = config.get("plugins", {}).get("entries", {})
        stored = entries.get(self.ctx.plugin_id, {}).get("settings", {})
        granted, skip = _servers.server_limits(stored, self.ctx.get_config)
        full = entries.get("mcp-events", {})
        limits = {**full.get("config", {}), **full.get("settings", {})}
        allowed = _servers.grant(limits.get("servers"))
        excluded = _servers.names(limits.get("skip", []))
        if allowed is not None:
            granted = allowed if granted is None else sorted(set(granted).intersection(allowed))
        return _servers.read_servers(self.ctx.plugin_id, granted, skip=skip + excluded, standdown=standdown, servers=owners)

    def service(self, owner):
        return Service(self, owner)

    def interactive(self, kwargs, *, choosing=True):
        return _choice.interactive(self.ctx, _session_key(kwargs), choosing=choosing)

    def active_turn(self, kwargs):
        if not self.ask or self.interactive(kwargs):
            return True
        # An idle wake in a viewer-created session has no person submitting
        # this turn. Hermes identifies its session policy and finite runs.
        try:
            from approval import context
            return context.is_local_interactive_session() and not context._no_user_can_answer()
        except (ImportError, AttributeError, RuntimeError):
            return False

    def pick(self, slash):
        return _choice.pick(self.ctx, self.name, slash)

    def slash(self, raw_args, **kwargs):
        if raw_args.strip():
            return f"/{self.name}-events takes no arguments. Type /{self.name}-events."
        return self.choose(True, kwargs)

    @property
    def picker_marker(self):
        return self.ctx.state.data_dir / "events-picker-offered"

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
                    return f"Open /{self.name}-events in a local session to choose."
                with self.group.lock:
                    self.controls(False, None)
            reply = self.pick(slash)
            with self.group.lock:
                reason = self.unavailable_reason()
                if reason:
                    return reason
                if type(reply) is not bool or not self.interactive(kwargs):
                    return f"Open /{self.name}-events in a local session to choose."
                self.ctx.state.set(CHOICE, reply)
                self.group.refresh()
            return f"Events for {self.name} is " + ("on." if reply else "off.")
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
            schema = {"name": name, "description": f"Open the Hermes Events picker for {self.name}.",
                      "parameters": {"type": "object", "properties": {}, "additionalProperties": False}}
            self.offer_tool = self.ctx.register_tool(name=name, toolset=self.ctx.plugin_id, schema=schema, handler=offer)
        if not offer_picker and self.offer_tool is not None:
            self.offer_tool.dispose()
            self.offer_tool = None

    def session(self, **kwargs):
        self.group.refresh()
        for service in list(self.group.services.values()):
            if (service.leader is self and service.helper is None and service.owner.active_turn(kwargs)
                    and service.has_saved_watches()):
                _helper.spawn(service.ensure)

    def turn(self, user_message=None, is_first_turn=False, **kwargs):
        self.session(**kwargs)
        if (isinstance(user_message, str) and user_message.lstrip().startswith(WAKE_PREFIX)) or kwargs.get("parent_session_id"):
            return
        key = _session_key(kwargs)
        for service in list(self.group.services.values()):
            if service.leader is self and service.helper is not None and service.owner.active_turn(kwargs):
                service.restart_if_changed()
                if key:
                    _helper.spawn(service.spoke, key)
        reason = self.unavailable_reason()
        if reason == self.grant_instruction() and self.interactive(kwargs, choosing=False):
            self.show_grant_once(reason)
        elif not reason and self.offer_tool and self.interactive(kwargs):
            result = self.choose(False, kwargs)
            if not self.hinted and result.startswith(("Open /", "Could not save")):
                self.hinted = _choice.notice(self.ctx, result)

    def show_grant_once(self, text):
        # Independent Hermes processes can share one profile. Claim the notice
        # atomically and release it if this surface cannot deliver it.
        try:
            marker = self.ctx.state.data_dir / "events-grant-notice"
            marker.parent.mkdir(parents=True, exist_ok=True)
            marker.touch(mode=0o600, exist_ok=False)
            if not _choice.notice(self.ctx, f"/{self.name}-events shows the full command. {text}"):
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


class Service(Runtime):
    def __init__(self, leader, owner):
        super().__init__(owner.ctx, owner.home)
        self.leader, self.owner = leader, owner
        self.handles = []

    def permitted(self):
        return (not self.retired and self.owner.available() and allows_service(self.owner, self.owner.answer())
                and self.leader.available() and allows_service(self.leader, self.leader.answer()))

    def wanted(self, config=None):
        if not self.permitted():
            return {}, {}
        try:
            return self.owner.servers(config)
        except (ImportError, OSError, RuntimeError, TypeError, ValueError, AttributeError, KeyError):
            return {}, {}

    def _state(self):
        return self.home / "bundled-events" / self.owner.name

    def helper_environment(self):
        env = super().helper_environment()
        for key in ("MCP_EVENTS_PUBLIC_URL", "MCP_EVENTS_RECEIVER_PORT"):
            selected = env.get(f"{key}__{self.owner.name}")
            for variable in list(env):
                if variable.startswith(key + "__"):
                    del env[variable]
            if selected is not None:
                env[key] = selected
        return env

    def rule(self, name, args):
        return self.owner.prefix + super().rule(name, args)

    def _on_request(self, method, params, servers=None):
        if not self.permitted():
            return {"ok": False, "why": "The owner no longer permits this wake."}
        if method == "wake" and isinstance(params.get("text"), str):
            text = params["text"].removeprefix(WORDS["wakeHeader"] + "\n")
            header = f"[mcp-events] Automatic Events notification from {self.owner.name}. Read event IDs with {self.owner.prefix}get_event."
            params = {**params, "text": header + "\n" + text}
        return super()._on_request(method, params, servers)

    def publish(self):
        names = {}
        for tool in WORDS["tools"]:
            short = tool["name"]
            name = self.owner.prefix + short
            names[name] = short

            def handler(params, _name=short, **kwargs):
                if not self.permitted() or not self.owner.active_turn(kwargs):
                    return json.dumps({"plugin": self.owner.name, "error": "This Events service is inactive."})
                result = json.loads(self.call(_name, params if isinstance(params, dict) else {}, kwargs))
                return json.dumps({"plugin": self.owner.name, **result}, ensure_ascii=False)

            schema = {"name": name, "description": self.owner.name + ". " + tool["description"],
                      "parameters": tool["parameters"]}
            handle = self.leader.ctx.register_tool(name=name, toolset=self.leader.ctx.plugin_id, schema=schema, handler=handler)
            if handle is None:
                raise RuntimeError(f"Hermes could not register {name}.")
            self.handles.append(handle)

        def pre_tool(tool_name=None, args=None, **kwargs):
            if tool_name not in names:
                return
            if not self.permitted() or not self.owner.active_turn(kwargs):
                return {"action": "block", "message": "The Events service is inactive."}
            answer = approval(self, names[tool_name], args, **kwargs)
            if answer:
                answer["message"] = self.owner.name + ": " + answer["message"]
            return answer
        self.handles.append(self.leader.ctx.register_hook("pre_tool_call", pre_tool))

    def stop(self, withdrawn=False):
        # A withdrawn grant ends lasting webhook subscriptions on the old
        # connection. A handoff keeps the subscriptions for their next owner.
        with self._lock:
            self.retired = True
        if withdrawn and self.helper is not None:
            self.restart_if_changed()
        self.close()
        while self.handles:
            self.handles.pop().dispose()


def join(ctx):
    # The validation probe records registrations without a live plugin manager.
    if getattr(ctx, "manifest", None) is None:
        return
    from hermes_constants import get_hermes_home
    name = ctx.manifest.name
    home = Path(get_hermes_home()).resolve()
    if (ctx.manifest.source != "user"
            or not re.fullmatch(r"(?!.*(?:--|\.\.))[a-z0-9](?:[a-z0-9.-]{0,62}[a-z0-9])?", name)
            or name == "mcp-events" or ctx.plugin_id != name + "/runtime"):
        return
    isolated = os.environ.get("HERMES_PLUGIN_HOST_PROCESS") == "1"
    group = None if isolated else group_for(ctx)
    if not isolated and (group is None or ctx._manager.home_path != home):
        return
    member = Member(ctx, group, home)
    try:
        if not member.bound():
            return
    except (AttributeError, KeyError, OSError, RuntimeError, TypeError, ValueError, RecursionError):
        return
    member.command = ctx.register_command(name + "-events", member.slash,
                                          description=f"Choose whether to turn on Events for {name}.")
    if isolated:
        return
    with group.lock:
        group.members[name] = member
        ctx.on_unload(member.leave)
        ctx.register_hook("on_session_open", member.session)
        ctx.register_hook("pre_llm_call", member.turn)
        group.refresh()
    return member
