"""mcp-files for Hermes: the /mcp-files command (experimental).

Hermes binds its chooser (``ctx.ask_choice``) to the thread a slash command runs in, so a call of a server's tool
is made from the command, and the person answers its question in Hermes's own chooser, a part at a time. A Node
helper per session (``dist/helper.mjs``, bundled from ``../src/helper.ts``) does the rest with the shared Files
client: it connects to the server, checks and downloads the files, and saves them. Sessions don't share a helper, so
they don't share a server's connection either.

Servers: only those named for this plugin (``plugins.entries.mcp-files.settings.servers``) that Hermes has in
``mcp_servers``, read as Hermes's other polyfills read them (``_servers.py``). One with a tool filter is left alone.
"""
import json
import math
import os
import time
from copy import deepcopy
from dataclasses import dataclass, field
from pathlib import Path
from queue import Empty, Queue
from threading import Event, Lock
from uuid import uuid4

from . import _helper, _servers

USAGE = '/mcp-files servers | describe SERVER TOOL | call SERVER TOOL {"arg":"value"}'
NO = "Do not call it"
YES = "Call it and save its files"
MORE = "Show the rest"
FILTERS = ("tools", "enabled_tools", "disabled_tools", "include_tools", "exclude_tools")
# The plugin's settings, as plugins.entries.mcp-files.settings gives them, and the setting each one is.
SETTINGS = {"dir": "MCP_FILES_DIR", "max_mb": "MCP_FILES_MAX_MB", "origins": "MCP_FILES_ORIGINS",
            "connect_timeout_ms": "MCP_FILES_CONNECT_TIMEOUT_MS"}
# How long a question stays open: the helper gives up on it a little later.
QUESTION_WAIT = 9 * 60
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
    sequence: int = 0


def finite_number(token, convert=float):
    value = float(token)
    if not math.isfinite(value):
        raise ValueError("Tool arguments must use finite JSON numbers.")
    return convert(token) if convert is int else value


def parse(raw):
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
    raise ValueError(USAGE)


def choose(ask, parts):
    """The person's answer to a question in ``parts``: only the last part offers to call."""
    for index, part in enumerate(parts):
        last = index == len(parts) - 1
        title = f"mcp-files (part {index + 1} of {len(parts)})\n" if len(parts) > 1 else ""
        try:
            choice = ask(_servers.shown(title + part, 2000), [NO, YES if last else MORE])
        except Exception:  # noqa: BLE001
            choice = None
        if last and choice == YES:
            return {"action": "accept", "content": {"decision": "call"}}
        if last or choice != MORE:
            return {"action": "decline" if choice == NO else "cancel"}
    return {"action": "cancel"}


def register(ctx):
    if os.environ.get("MCP_FILES_OFF") == "1":
        return
    from gateway.session_context import get_session_env
    from hermes_constants import get_hermes_home

    home = Path(get_hermes_home())
    lock = Lock()
    stopping = Event()
    # One current durable session per route. Idle sessions retain only their target memory.
    sessions = {}
    # Each command's question queue, and the servers it was started with.
    requests = {}

    def configuration():
        _servers.check_profile(home)
        config = _servers.raw_config()
        raw = config.get("mcp_servers") or {}
        entry = ((config.get("plugins") or {}).get("entries") or {}).get("mcp-files") or {}
        stored_settings = entry.get("settings") or {}
        # Every server, unless the settings name some (in the file as it is now, and as Hermes loaded it), less `skip`.
        stored = _servers.grant(stored_settings.get("servers"))
        granted = None if stored is None else [name for name in _servers.names(ctx.get_config("servers", [])) if name in stored]
        skip = sorted(set(_servers.names(stored_settings.get("skip"))) | set(_servers.names(ctx.get_config("skip", []))))
        servers, skipped = _servers.read_servers("mcp-files", granted, skip=skip, servers=raw)
        # A tool filter is Hermes's; a second connection would have to keep to it, and this one leaves the server alone.
        for name in list(servers):
            if any(k in (raw.get(name) or {}) for k in FILTERS):
                del servers[name]
                skipped[name] = "Hermes limits this server's tools, and mcp-files leaves a server with a tool filter alone"
        settings = {}
        for key, name in SETTINGS.items():
            value = ctx.get_config(key, None)
            if isinstance(value, (str, int, float)) and not isinstance(value, bool):
                settings[name] = str(value)
        config = {"base": str(home / "mcp-files"), "table": {"servers": servers, "skipped": skipped},
                  "settings": settings}
        # Keep the raw definitions in Python. A field omitted by the Node projection
        # can still change what the user granted. Freeze the snapshot before asking.
        revision = (config, deepcopy(raw), granted, stored, skip,
                    deepcopy({k: stored_settings.get(k) for k in SETTINGS}))
        return config, revision

    def host(method, params):
        if method != "ask":
            raise ValueError("Unknown mcp-files request")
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
            return {"unavailable": "the session, MCP servers or mcp-files settings changed"}
        reply = Queue(maxsize=1)
        events.put(("ask", (params, reply)))
        try:
            decision = reply.get(timeout=QUESTION_WAIT)
        except Empty:
            return {"unavailable": "the question was open for nine minutes, and lapsed"}
        return decision if current() else {"unavailable": "the session, MCP servers or mcp-files settings changed while the question was open"}

    def enter(key, sid):
        retired = None
        with lock:
            if stopping.is_set():
                raise ValueError("mcp-files is stopping")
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
                    if idle >= MEMORY_IDLE or (not session.child and not session.targets):
                        session.targets = []
                        del sessions[key]
            for child in children:
                child.close()

    def command(raw):
        key = get_session_env("HERMES_SESSION_KEY", "")
        sid = get_session_env("HERMES_SESSION_ID", "")
        if not key or not sid:
            return "Hermes did not say which session this is."
        try:
            session = enter(key, sid)
        except ValueError as exc:
            return str(exc)
        try:
            tool, args = parse(raw)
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
                result = child.request("call", {"tool": tool, "args": args, "id": rid, "config": config}, timeout=QUESTION_WAIT + 6 * 60)
                with lock:
                    # Python callers can resume in a different order from the Node replies.
                    if sessions.get(key) is session and session.child is child and result["sequence"] > session.sequence:
                        session.sequence = result["sequence"]
                        session.targets = result["targets"]
                parts = [result.get("text", "")] + [b.get("text", json.dumps(b, ensure_ascii=False))
                                                    for b in result.get("content", [])]
                output = "\n".join(p for p in parts if p)
            except Exception as exc:  # noqa: BLE001
                output = f"mcp-files could not finish: {exc}"
            finally:
                release(session)
            events.put(("done", output))

        _helper.spawn(call, name="hermes-mcp-files-call")
        try:
            while True:
                event, value = events.get(timeout=QUESTION_WAIT + 7 * 60)
                if event == "done":
                    return value
                question, reply = value
                reply.put(choose(ctx.ask_choice, question.get("pages") or [question.get("message", "")]))
        except Empty:
            return "Hermes did not finish the mcp-files request."
        finally:
            with lock:
                requests.pop(rid, None)

    def close():
        stopping.set()
        with lock:
            children = [s.child for s in sessions.values() if s.child]
            requests.clear()
            for session in sessions.values():
                session.targets = []
            sessions.clear()
        for child in children:
            child.close()

    ctx.register_command("mcp-files", command,
                         description="Call an MCP server's tool and save the files it returns (experimental)",
                         args_hint=USAGE)
    _helper.spawn(reap, name="hermes-mcp-files-idle")
    ctx.on_unload(close)
