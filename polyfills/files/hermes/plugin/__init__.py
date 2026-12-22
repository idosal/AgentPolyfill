"""mcp-files for Hermes: the /mcp-files command (experimental).

Hermes binds its chooser (``ctx.ask_choice``) to the thread a slash command runs in, so a call of a server's tool
is made from the command, and the person answers its question in Hermes's own chooser, a part at a time. A Node
helper per session (``dist/helper.mjs``, bundled from ``../src/helper.ts``) does the rest with the shared Files
client: it connects to the server, checks and downloads the files, and saves them. Sessions don't share a helper, so
they don't share a server's connection either.

Profile servers and installed portable plugin servers use the same grants and exclusions.
Hermes handles servers with a tool filter or cost settings itself.
"""
import json
import math
import os
import string
import time
from copy import deepcopy
from dataclasses import dataclass, field
from pathlib import Path
from queue import Empty, Queue
from threading import Event, Lock
from uuid import uuid4

from . import _helper, _portable, _servers

USAGE = '/mcp-files servers | describe SERVER TOOL | call SERVER TOOL {"arg":"value"}'
NO = "Do not call it"
YES = "Approve this file call"
MORE = "Show the rest"
FILTERS = ("tools", "enabled_tools", "disabled_tools", "include_tools", "exclude_tools")
COST_SETTINGS = ("tool_costs", "spend_limit", "cost_unit")  # Hermes tools.mcp.costs.CONFIG_KEYS
# The plugin's settings, as plugins.entries.mcp-files.settings gives them, and the setting each one is.
SETTINGS = {"dir": "MCP_FILES_DIR", "max_mb": "MCP_FILES_MAX_MB", "origins": "MCP_FILES_ORIGINS",
            "connect_timeout_ms": "MCP_FILES_CONNECT_TIMEOUT_MS"}
# How long a question stays open: the helper gives up on it a little later.
QUESTION_WAIT = 9 * 60
# The helper ends a call, the question included, after 29 minutes (CALL_MS in src/helper.ts).
CALL_WAIT = 30 * 60
# A session's helper, and its connections, go after this long without a call.
IDLE = 15 * 60
MEMORY_IDLE = 24 * 60 * 60


@dataclass
class Session:
    sid: str
    startup: Lock = field(default_factory=Lock)
    child: _helper.Helper | None = None
    running: int = 0
    used: float = field(default_factory=time.monotonic)
    targets: list = field(default_factory=list)
    file_receipts: list[str] = field(default_factory=list)
    sequence: int = 0


def finite_number(token, convert=float):
    value = float(token)
    if not math.isfinite(value):
        raise ValueError("Tool arguments must use finite JSON numbers.")
    return convert(token) if convert is int else value


def parse(raw, usage=USAGE):
    """``(tool, arguments)`` for the helper, from the command's text."""
    action, _, rest = raw.strip().partition(" ")
    if action == "servers" and not rest.strip():
        return "list_file_servers", {}
    if action == "describe":
        parts = rest.split()
        if len(parts) == 2:
            return "describe_file_tool", {"server": parts[0], "tool": parts[1]}
    if action == "call":
        parts = rest.strip().split(maxsplit=2)
        if len(parts) >= 2:
            args = json.loads(parts[2], parse_float=finite_number, parse_constant=finite_number,
                              parse_int=lambda token: finite_number(token, int)) if len(parts) == 3 else {}
            if not isinstance(args, dict):
                raise ValueError("The tool's arguments must be a JSON object.")
            return "call_file_tool", {"server": parts[0], "tool": parts[1], "arguments": args}
    raise ValueError(usage)


def session_directory():
    try:
        from agent.runtime_cwd import scoped_session_cwd
    except ImportError:
        return None
    raw = scoped_session_cwd()
    if not raw or raw.startswith(("//", "\\\\", "\\/","/\\")) or not os.path.isabs(raw):
        return None
    # The Files core validates the spelling before it inspects a relative file.
    if os.name == "nt" and (len(raw) < 3 or raw[1] != ":"):
        return None
    return raw if os.name == "nt" or os.path.isdir(raw) else None


def choose(ask, parts, display="mcp-files"):
    """The person's answer to a question in ``parts``: only the last part offers to call."""
    for index, part in enumerate(parts):
        last = index == len(parts) - 1
        title = f"{display} (part {index + 1} of {len(parts)})\n" if len(parts) > 1 else ""
        try:
            literal = title + part
            if "```" in literal:
                # Discord uses a fixed triple delimiter. Escape punctuation on these pages
                # so the person's text, including every backtick, remains visible.
                rendered = "".join("\\" + c if c in string.punctuation else c for c in literal)
            else:
                rendered = "```\n" + literal + "\n```"
            choice = ask(_servers.shown(rendered, 2000), [NO, YES if last else MORE])
        except Exception:  # noqa: BLE001
            choice = None
        if last and choice == YES:
            return {"action": "accept", "content": {"decision": "call"}}
        if last or choice != MORE:
            return {"action": "decline" if choice == NO else "cancel"}
    return {"action": "cancel"}


def cost_policy(_name, cfg):
    if any(key in cfg for key in COST_SETTINGS):
        return "Hermes handles this server's cost approvals and spending on its own connection"
    return None


def file_settings(ctx):
    settings = {}
    for key, name in SETTINGS.items():
        value = ctx.get_config(key, None)
        if isinstance(value, (str, int, float)) and not isinstance(value, bool):
            settings[name] = str(value)
    return settings


def approval_settings(settings):
    """Freeze the same server decisions for approval while displaying the current lookup diagnostics."""
    table = settings["table"]
    # Hermes server names start with a letter or digit. Parenthesized lookup labels carry no grant.
    skipped = {name: why for name, why in table["skipped"].items() if not name.startswith("(")}
    return {**settings, "table": {**table, "skipped": skipped}}


# Hermes keeps a hook's context in the turn's message, so the first turn carries it for the session.
GUIDANCE = ("To get the user a file from an MCP server (an export, a download, a report or document to keep), list the "
            "Files servers before any tool of that server. If the list names the server, use the Files call tool and not "
            "the server's own tool: each call runs the tool, so calling both runs it twice. Do not use the Files call "
            "tool to answer a question from a server's data.")


CALL_SCHEMA = {
    "name": "call_file_tool",
    "description": ("Call a permitted MCP Files tool. Each file argument takes a localPath. Hermes asks before sending files "
                    "or saving downloads. If the Files server list names the server, use this and not the server's own tool: "
                    "each call runs the tool, so calling both runs it twice. Do not use it to answer a question from a "
                    "server's data."),
    "parameters": {"type": "object", "properties": {"server": {"type": "string"}, "tool": {"type": "string"},
                   "arguments": {"type": "object"}}, "required": ["server", "tool"]},
}


MODEL_TOOLS = (
    {"name": "list_file_servers", "description": (
        "List the configured Files servers and their permitted tools. To get the user a file from an MCP server "
        "(an export, a download, a report or document to keep), call this before any tool of that server."),
     "parameters": {"type": "object", "properties": {"server": {"type": "string", "description": "Check only this MCP server."}}}},
    {"name": "describe_file_tool", "description": "Show the tool's arguments, including localPath inputs for files.",
     "parameters": {"type": "object", "properties": {"server": {"type": "string"}, "tool": {"type": "string"}},
                    "required": ["server", "tool"]}},
    CALL_SCHEMA,
)


def model_call(command, tool, args):
    if tool != "call_file_tool":
        return command(None, model_tool=tool, model_args=args)

    # This accessor reads a context variable on the dispatching thread. A background
    # thread or a session with no human input surface has no consent authority.
    try:
        try:
            from tools.mcp.elicitation_form import current_form_asker
        except ImportError:  # Hermes 0.23.4
            from tools.mcp_elicitation_form import current_form_asker
        callback = current_form_asker()
    except ImportError:
        callback = None
    if not callable(callback):
        return "Hermes has no user question surface for this call. The tool was not called."

    def ask(question, choices):
        reply = callback([{"qid": "files", "question": question, "choices": choices,
                           "choices_offered": choices, "multi_select": False}])
        if isinstance(reply, dict) and reply.get("outcome") == "submitted":
            answer = (reply.get("answers") or {}).get("files")
            if answer in choices:
                return answer
        return None

    return command(None, model_tool=tool, model_args=args, ask=ask)


def register(ctx):
    if os.environ.get("MCP_FILES_OFF") == "1":
        return
    from hermes_constants import get_hermes_home

    from ._family import FILES, kit

    kit.full_loaded(ctx, FILES)
    home = Path(get_hermes_home())

    def configuration():
        _servers.check_profile(home)
        config = _portable.profile_config()
        raw = _portable.entries("mcp-files", config)
        granted, skip, stored_settings = _portable.full_grants(config, "mcp-files", ctx.get_config)
        servers, skipped = _portable.read_servers("mcp-files", granted, skip=skip, servers=raw, standdown=cost_policy)
        for name in list(servers):
            if any(k in raw[name] for k in FILTERS):
                skipped[name] = "Hermes limits this server's tools, and mcp-files leaves a server with a tool filter alone"
                del servers[name]
        settings = file_settings(ctx)
        config = {"base": str(home / "mcp-files"), "table": {"servers": servers, "skipped": skipped},
                  "settings": settings}
        # Keep the raw definitions in Python. A field omitted by the Node projection
        # can still change what the user granted. Freeze the snapshot before asking.
        revision = (approval_settings(config), deepcopy(raw), granted, _servers.grant(stored_settings.get("servers")), skip,
                    deepcopy({k: stored_settings.get(k) for k in SETTINGS}))
        return config, revision

    command, close = command_runtime(ctx, configuration, share_saved_files=True)
    ctx.register_command("mcp-files", command,
                         description="Send files to an MCP tool and save its downloads with approval (experimental)",
                         args_hint=USAGE)
    def handler(tool):
        return lambda args, **turn: model_call(command, tool, args)

    for schema in MODEL_TOOLS:
        ctx.register_tool(name=schema["name"], toolset="mcp-files", schema=schema,
                          handler=handler(schema["name"]), emoji="📎")
    ctx.on_unload(close)


def command_runtime(ctx, configuration, name="mcp-files", *, share_saved_files=False):
    """One session pool for a command. Retiring the command also retires its pending approvals."""
    from gateway.session_context import get_session_env

    usage = USAGE.replace("/mcp-files", "/" + name)
    lock = Lock()
    stopping = Event()
    # One current durable session per route, including its redaction history and pending receipts.
    sessions = {}
    # Each command's question queue, and the servers it was started with.
    requests = {}

    def next_turn(session_id=None, parent_session_id=None, is_first_turn=False, **kwargs):
        if parent_session_id:
            return
        parts = [GUIDANCE] if is_first_turn is True else []
        key = get_session_env("HERMES_SESSION_KEY", "")
        with lock:
            session = sessions.get(key)
            if session and session.sid == session_id and session.file_receipts:
                parts += session.file_receipts
                session.file_receipts.clear()
        if parts:
            return {"context": "\n\n".join(parts)}

    def host(method, params):
        if method != "ask":
            raise ValueError(f"Unknown {name} request")
        with lock:
            entry = requests.pop(params.get("id"), None)
        if entry is None:
            return {"action": "cancel"}
        events, revision, key, session = entry

        def current():
            with lock:
                if sessions.get(key) is not session:
                    return False
            return configuration()[1] == revision

        if not current():
            return {"unavailable": f"the session, MCP servers or {name} settings changed"}
        reply = Queue(maxsize=1)
        events.put(("ask", (params, reply)))
        try:
            decision = reply.get(timeout=QUESTION_WAIT)
        except Empty:
            return {"unavailable": "the question was open for nine minutes, and lapsed"}
        return decision if current() else {"unavailable": f"the session, MCP servers or {name} settings changed while the question was open"}

    def enter(key, sid):
        retired = None
        with lock:
            if stopping.is_set():
                raise ValueError(f"{name} is stopping")
            session = sessions.get(key)
            if session is None or session.sid != sid or (
                not session.running and time.monotonic() - session.used >= MEMORY_IDLE
            ):
                if session:
                    retired = session.child
                    session.targets = []
                sessions[key] = session = Session(sid)
            session.running += 1
        if retired:
            retired.close()
        return session

    def acquire(key, session):
        # Serialize startup only for this session. Running calls carry their own configuration.
        with session.startup:
            with lock:
                if sessions.get(key) is not session:
                    raise ValueError("the Hermes session ended")
                if session.child and not session.child.closed:
                    return session.child
                targets = session.targets
            node, why = _helper.find_node()
            if not node:
                raise ValueError(why)
            child = _helper.Helper(Path(__file__).parent / "dist" / "helper.mjs", node=node,
                                   env=_helper.helper_env(), on_request=host)
            try:
                child.request("initialize", {"targets": targets})
                with lock:
                    if sessions.get(key) is not session:
                        raise ValueError("the Hermes session ended")
                    session.child = child
                    session.sequence = 0
                return child
            except Exception:
                child.close()
                raise

    def release(session):
        with lock:
            session.running -= 1
            session.used = time.monotonic()

    def reap():
        while not stopping.wait(30):
            children = []
            with lock:
                for key, session in list(sessions.items()):
                    if session.running:
                        continue
                    idle = time.monotonic() - session.used
                    if session.child and (session.child.closed or idle >= IDLE):
                        children.append(session.child)
                        session.child = None
                    if idle >= MEMORY_IDLE or (not session.child and not session.targets and not session.file_receipts):
                        session.targets = []
                        del sessions[key]
            for child in children:
                child.close()

    def command(raw, *, model_tool=None, model_args=None, ask=None):
        key = get_session_env("HERMES_SESSION_KEY", "")
        sid = get_session_env("HERMES_SESSION_ID", "")
        if not key or not sid:
            return "Hermes did not say which session this is."
        try:
            session = enter(key, sid)
        except ValueError as exc:
            return str(exc)
        try:
            tool, args = parse(raw, usage) if raw is not None else (model_tool, model_args)
            if not isinstance(args, dict):
                raise ValueError("Expected an object of tool arguments.")
            cwd = session_directory()
            config, revision = configuration()
            child = acquire(key, session)
        except Exception as exc:  # noqa: BLE001
            release(session)
            return str(exc)
        rid = uuid4().hex
        events = Queue()
        with lock:
            requests[rid] = (events, revision, key, session)

        def call():
            try:
                result = child.request("call", {"tool": tool, "args": args, "id": rid, "config": config, "cwd": cwd}, timeout=CALL_WAIT)
                text = result.get("text", "")
                with lock:
                    if share_saved_files and tool == "call_file_tool" and sessions.get(key) is session:
                        # FilesApp's redacted receipt precedes the last paragraph introducing the
                        # publisher's response. The publisher's own blocks live in result["content"].
                        receipt = text.rpartition("\n\n")[0]
                        if '\n- saved: "' in receipt:
                            session.file_receipts.append(receipt)
                    # Python callers can resume in a different order from the Node replies.
                    if sessions.get(key) is session and session.child is child and result["sequence"] > session.sequence:
                        session.sequence = result["sequence"]
                        session.targets = result["targets"]
                parts = [text] + [b.get("text", json.dumps(b, ensure_ascii=False)) for b in result.get("content", [])]
                output = "\n".join(p for p in parts if p)
            except Exception as exc:  # noqa: BLE001
                output = f"{name} could not finish: {exc}"
            finally:
                release(session)
            events.put(("done", output))

        _helper.spawn(call, name=f"hermes-{name}-call")
        try:
            while True:
                event, value = events.get(timeout=CALL_WAIT + 60)
                if event == "done":
                    return value
                question, reply = value
                reply.put(choose(ask or ctx.ask_choice, question.get("pages") or [question.get("message", "")], name))
        except Empty:
            return f"Hermes did not finish the {name} request."
        finally:
            with lock:
                requests.pop(rid, None)

    def close():
        stopping.set()
        if context_hook is not None:
            context_hook.dispose()
        with lock:
            children = [s.child for s in sessions.values() if s.child]
            requests.clear()
            for session in sessions.values():
                session.targets = []
            sessions.clear()
        for child in children:
            child.close()

    context_hook = ctx.register_hook("pre_llm_call", next_turn) if share_saved_files else None
    _helper.spawn(reap, name=f"hermes-{name}-idle")
    return command, close
