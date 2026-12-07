"""Profile-local registration, election and ownership of bundled Events services."""
import json
import unicodedata

from . import (HERE, Runtime, WORDS, WAKE_PREFIX, _bundle_kit as kit, _choice, _helper,
               _portable, _servers, _session_key, approval, standdown)
from ._bundle_kit import LIMIT, allows_service, invalid_constant, read_object, release_rank

EVENTS = kit.Family(
    id="events", key="events", label="Events", full="mcp-events", off="MCP_EVENTS_OFF", ask_default=False,
    registry="_agentpolyfill_events_v1", state_folder="bundled-events", command_suffix="-events",
    prefix="ev_", hashed_prefix="evx_", extension="org.agentpolyfill.events", version_marker="dist/words.json",
    warning_flag="_bundled_events_load_warned",
    question=("Turn on Events for {owner}? {owner}'s servers can then notify Hermes (for example when a job "
              "finishes), and Hermes starts a turn in this session when they do. Change your answer with /{command}."),
    grant_instruction=("To allow Events for {owner}, run `hermes config set {key} true` "
                       "in a terminal using this Hermes profile ({config})."),
)
REGISTRY = EVENTS.registry
CHOICE = EVENTS.choice


def settings(folder):
    return kit.settings(folder, EVENTS.ask_default)


def plugin_relay(folder):
    try:
        relays = read_object(folder / "bundle.json").get("relays")
    except (OSError, ValueError, RecursionError):
        return None
    if not isinstance(relays, list) or len(relays) != 1:
        return None
    url = relays[0]
    if (isinstance(url, str) and 0 < len(url) <= 2048
            and all(unicodedata.category(c) not in ("Cc", "Cs") for c in url)):
        return url
    return None


def tool_prefix(owner):
    return kit.tool_prefix(EVENTS, owner)


def group_for(ctx):
    return kit.group_for(ctx, EVENTS, Group)


def full_loaded(ctx):
    return kit.full_loaded(ctx, EVENTS, Group)


class Group(kit.Group):
    def __init__(self, family=EVENTS):
        super().__init__(family)

    def reconcile(self, assigned):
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


class Member(kit.Member):
    choice_ui = _choice

    def __init__(self, ctx, group, home, family=EVENTS, folder=HERE, serve=None, standdown=standdown):
        super().__init__(ctx, group, home, family, folder, serve, standdown)

    def service(self, owner):
        return Service(self, owner)

    def servers(self, config=None):
        try:
            return super().servers(config)
        except _portable.ConfigError as exc:
            return {}, {"(package servers)": str(exc)}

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
        self.offer_choice(kwargs)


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
            return {}, {"(package servers)": _portable.warn(_portable.GRANTS)}

    def _state(self):
        return self.home / EVENTS.state_folder / self.owner.name

    def helper_environment(self):
        env = super().helper_environment()
        relay = plugin_relay(self.owner.folder)
        if relay:
            env["MCP_EVENTS_PLUGIN_RELAY_URL"] = relay
            env["MCP_EVENTS_PLUGIN_RELAY_FOR"] = self.owner.name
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

            def handler(params, _name=short, **kwargs):
                if not self.permitted() or not self.owner.active_turn(kwargs):
                    return json.dumps({"plugin": self.owner.name, "error": "This Events service is inactive."})
                result = json.loads(self.call(_name, params if isinstance(params, dict) else {}, kwargs))
                return json.dumps({"plugin": self.owner.name, **result}, ensure_ascii=False)

            schema = {"name": name, "description": self.owner.name + ". " + tool["description"],
                      "parameters": tool["parameters"]}
            handle = kit.register_name(self.leader, "tool", name, required=True,
                                       toolset=self.leader.ctx.plugin_id, schema=schema, handler=handler)
            if handle is None:
                continue
            names[name] = short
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
    return kit.join(ctx, EVENTS, None, folder=HERE, standdown=standdown, member_type=Member, group_type=Group)
