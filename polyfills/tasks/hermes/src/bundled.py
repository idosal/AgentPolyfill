"""Hermes Tasks for the elected publishers' server tables."""
import json
import shlex
from queue import Empty, Queue
from threading import Event, RLock
from uuid import NAMESPACE_URL, uuid4, uuid5

from . import _bundle_kit as kit, _portable, _helper, _servers

# build.mjs includes the shared tool definitions from plugin/_task_tools.py in this entry point.

class TasksFamily(kit.Family):
    def command(self, owner):
        # Double hyphens cannot occur in a publisher name. /mcp-tasks belongs to the full plugin.
        return "mcp--tasks" if owner == "mcp" else super().command(owner)


TASKS = TasksFamily(
    id="tasks", key="tasks", label="Tasks", full="mcp-tasks", off="MCP_TASKS_OFF", ask_default=False,
    registry="_agentpolyfill_tasks_v1", state_folder="bundled-tasks", command_suffix="-tasks",
    prefix="tk_", hashed_prefix="tkx_", extension="org.agentpolyfill.tasks", version_marker="version.json",
    marker_name="mcp-tasks-hermes", warning_flag="_bundled_tasks_load_warned",
    question=("Turn on Tasks for {owner}? You can then run tasks on its servers. Hermes asks before "
              "each task starts. Change your answer with /{command}."),
)


def leave_to_hermes(name, cfg):
    if any(key in cfg for key in ("tools", "enabled_tools", "disabled_tools", "include_tools", "exclude_tools")):
        return "This server has a host tool filter."


def parse(command, raw):
    action, _, rest = raw.strip().partition(" ")
    fields = rest.split(maxsplit=2)
    if action in ("list", "servers") and not fields:
        return action, {}, None
    if action == "start" and len(fields) >= 2:
        args = json.loads(fields[2]) if len(fields) == 3 else {}
        if not isinstance(args, dict):
            raise ValueError("Task arguments must be a JSON object.")
        return action, {"server": fields[0], "tool": fields[1], "arguments": args}, None
    if action == "input" and fields:
        task, _, answer = rest.strip().partition(" ")
        return action, {"task": task}, answer if answer else None
    if action in ("get", "result", "cancel") and len(fields) == 1:
        return action, {"task": fields[0]}, None
    raise ValueError(f'/{command} servers | list | start SERVER TOOL {{"arg":"value"}} | '
                     'get ID | result ID | cancel ID | input ID [text or JSON object]')


def thread_id(key):
    return str(uuid5(NAMESPACE_URL, "hermes-session:" + key))


class Member(kit.Member):
    def controls(self, show, answer):
        # The kit can offer its native picker on the first local turn without a model tool.
        self.offer_tool = show and answer is None and not self.picker_marker.exists()

    def turn(self, user_message=None, is_first_turn=False, **kwargs):
        # Recorded before the session is resumed, so a helper that starts now knows of the turn.
        self.group.refresh()
        publication = self.group.services.get(self)
        key = kit.session_key(kwargs)
        if publication and key and not kwargs.get("parent_session_id"):
            publication.tasks.turn_began(key, kwargs.get("turn_id"))
        super().turn(user_message, is_first_turn, **kwargs)

    def turn_ended(self, turn_id=None, **kwargs):
        publication = self.group.services.get(self)
        if publication:
            publication.tasks.turn_ended(turn_id)

    def session(self, **turn):
        super().session(**turn)
        publication = self.group.services.get(self)
        key = kit.session_key(turn)
        if (publication and key and not turn.get("parent_session_id")
                and all(member.active_turn(turn) for member in publication.members)):
            publication.tasks.resume(key)

    def slash(self, raw_args, **turn):
        if raw_args.strip() in ("", "status", "preference"):
            return super().slash(raw_args, **turn)
        if self.group is None:
            return self.unavailable_reason()
        with self.group.lock:
            self.group.refresh()
            reason = self.unavailable_reason()
            if reason:
                return reason
            publication = next((p for p in self.group.services.values() if self in p.members), None)
            if not publication:
                return f"To turn on Tasks for {self.name}, type /{self.command_name}."
            if self is not publication.leader:
                return f"Use /{publication.leader.command_name} for this group's Tasks commands."
            if not all(member.active_turn(turn) for member in publication.members):
                return self.session_instruction()
        key = kit.session_key(turn)
        if not key:
            return "Hermes did not identify this session."
        try:
            action, args, typed = parse(self.command_name, raw_args)
            return publication.tasks.call(key, action, args, typed=typed)
        except (ValueError, OSError, RuntimeError, TimeoutError) as exc:
            return str(exc)


class Group(kit.Group):
    def reconcile(self, assigned):
        # Transfer live session routes only between publications using the same store.
        previous = {p.tasks.base: p.tasks for p in self.services.values()}
        routes = {base: runtime.session_keys() for base, runtime in previous.items()}
        turns = {base: runtime.turns.snapshot() for base, runtime in previous.items()}
        super().reconcile(assigned)
        for publication in self.services.values():
            runtime = publication.tasks
            if previous.get(runtime.base) is not runtime:
                runtime.turns = Turns(turns.get(runtime.base))
                for key in routes.get(runtime.base, ()):
                    _helper.spawn(runtime.resume, key)


class Runtime:
    def __init__(self, publication):
        self.publication = publication
        self.leader = publication.leader
        self.command = self.leader.command_name
        self.base = (self.leader.home / TASKS.state_folder / ".combined"
                     if self.leader.combine else self.leader.state_folder)
        self.sessions = {}
        self.requests = {}
        self.lock = RLock()
        self.stopped = Event()
        self.watching = False
        self.turns = Turns()

    def turn_began(self, key, turn_id):
        self.turns.began(key, turn_id)
        with self.lock:
            current = self.sessions.get(key)
        if current:
            tell_turn(current[0], True)

    def turn_ended(self, turn_id):
        key = self.turns.ended(turn_id)
        with self.lock:
            current = self.sessions.get(key)
        if current:
            tell_turn(current[0], False)

    def inventory(self):
        if self.publication.closed or self.stopped.is_set():
            raise ValueError("This Tasks command is inactive.")
        _servers.check_profile(self.leader.home)
        profile = _portable.profile_config()
        tables = []
        for member in self.publication.members:
            if not member.available() or not kit.allows_service(member, member.answer()):
                raise ValueError("The Tasks group or its permissions changed.")
            servers, skipped = member.servers(profile)
            tables.append({"owner": member.name, "table": {"servers": servers, "skipped": skipped}})
        return tables

    def wake_allowed(self):
        ctx = self.leader.ctx
        try:
            return (_servers.injection_allowed(_servers.raw_config(), ctx.plugin_id)
                    and ctx._gateway_injection_allowed())
        except (AttributeError, OSError, RuntimeError, TypeError, ValueError):
            return False

    def grant_hint(self):
        plugin = self.leader.ctx.plugin_id.replace(".", r"\.")
        setting = shlex.quote(f"plugins.entries.{plugin}.allow_gateway_injection")
        return (f"Use /{self.command} get or result to poll. To let this command wake the session, "
                f"run `hermes config set {setting} true` in this Hermes profile.")

    def session_keys(self):
        with self.lock:
            return tuple(self.sessions)

    def helper(self, key):
        with self.lock:
            members = self.inventory()
            old = self.sessions.get(key)
            if old and not old[0].closed and old[1] == members:
                return old[0]
            if old:
                self.sessions.pop(key)[0].close()
            node, reason = _helper.find_node()
            if not node:
                raise ValueError(reason)

            def host(method, params):
                def still_allowed():
                    try:
                        return self.inventory() == members
                    except (AttributeError, KeyError, OSError, RuntimeError, TypeError, ValueError):
                        return False

                if not still_allowed():
                    return {"unavailable": "MCP server grants changed."} if method == "ask" else False
                if method == "wake":
                    return self.wake_allowed() and self.leader.ctx.inject_message(
                        params["text"] + f"\nUse {self.leader.prefix}provide_task_input for a pending question "
                        f"or {self.leader.prefix}get_task_result for a finished task.", role="user", session_key=key)
                if method != "ask":
                    raise ValueError("Unknown Tasks request.")
                with self.lock:
                    request = self.requests.get((key, params["id"]))
                if not request:
                    return {"action": "cancel"}
                reply = Queue(maxsize=1)
                request.put(("ask", (params, reply)))
                try:
                    answer = reply.get(timeout=110)
                except Empty:
                    return {"action": "cancel"}
                return answer if still_allowed() else {"unavailable": "MCP server grants changed."}

            child = _helper.Helper(self.leader.folder / "dist/helper.mjs", node=node,
                                   env=_helper.helper_env(), on_request=host)
            try:
                child.request("initialize", {"thread": thread_id(key), "base": str(self.base), "members": members,
                                             "busy": self.turns.busy(key), "command": self.command, "toolNames": {
                                                 tool: f"/{self.command} {action}" for action, tool in TASK_ACTIONS.items()}})
            except Exception:
                child.close()
                raise
            self.sessions[key] = child, members
            if not self.watching:
                self.watching = True
                _helper.spawn(self.watch, name="hermes-bundled-tasks-grants")
            return child

    def watch(self):
        while not self.stopped.wait(1):
            with self.lock:
                if not self.sessions:
                    self.watching = False
                    return
                try:
                    current = self.inventory()
                except Exception:
                    current = None
                for key, (child, tables) in list(self.sessions.items()):
                    if tables != current:
                        self.sessions.pop(key)
                        child.close()

    def resume(self, key):
        if (self.base / "threads" / thread_id(key) / "tasks.json").is_file():
            try:
                self.helper(key)
            except (ValueError, OSError, RuntimeError, TimeoutError):
                return

    def call(self, key, action, args, *, typed=None, form=None):
        if form is not None and action == "cancel" and not cancel_approved(args.get("task"), form):
            return "No cancellation request was sent."
        child = self.helper(key)
        rid = uuid4().hex
        events = Queue()
        with self.lock:
            self.requests[key, rid] = events

        def dispatch():
            try:
                result = child.request("call", {"tool": f"/{self.command} {action}", "args": args, "id": rid},
                                       timeout=122)
                text = result["text"] + "".join("\n" + json.dumps(b, ensure_ascii=False)
                                                for b in result.get("content", []))
            except Exception as exc:
                text = str(exc)
            events.put(("done", text))

        try:
            _helper.spawn(dispatch)
            while True:
                event, value = events.get(timeout=125)
                if event == "done":
                    return value if self.wake_allowed() else value + "\n" + self.grant_hint()
                question, reply = value
                reply.put(task_decision(question, args, typed, self.command, self.leader.ctx.ask_choice, form))
                if question["kind"] == "input":
                    typed = None
        except Empty:
            return "Hermes did not complete the task request."
        finally:
            with self.lock:
                self.requests.pop((key, rid), None)

    def close(self):
        self.stopped.set()
        with self.lock:
            for child, _ in self.sessions.values():
                child.close()
            self.sessions.clear()


def serve(publication, members):
    publication.tasks = Runtime(publication)

    actions = {tool: action for action, tool in TASK_ACTIONS.items()}

    def dispatch(tool, args, form, turn):
        key = kit.session_key(turn)
        if not key:
            return "Hermes did not identify this session."
        try:
            return publication.tasks.call(key, actions[tool], args, form=form)
        except (ValueError, OSError, RuntimeError, TimeoutError) as exc:
            return str(exc)

    for name, description, parameters in TASK_TOOLS:
        publication.tool(name, handler=task_model_handler(name, dispatch),
                         schema={"description": description, "parameters": parameters})
    return publication.tasks.close


def register_bundle(ctx):
    member = kit.join(ctx, TASKS, serve, member_type=Member, group_type=Group, standdown=leave_to_hermes)
    if member is not None:
        ctx.register_hook("on_session_end", member.turn_ended)
    return member
