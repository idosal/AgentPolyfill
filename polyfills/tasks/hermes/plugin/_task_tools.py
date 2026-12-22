"""Tool schemas and consent shared by the full and bundled Hermes Tasks plugins."""
import json
import string
from threading import Lock
import time

from . import _servers

TASK_ACTIONS = {"servers": "list_task_servers", "list": "list_tasks", "start": "start_task",
                "get": "get_task", "result": "get_task_result", "input": "provide_task_input", "cancel": "cancel_task"}
_TASK = {"type": "object", "properties": {"task": {"type": "string", "description": "This session's task ID (t-…)."}},
         "required": ["task"]}
_SERVERS = {"type": "object", "properties": {"server": {"type": "string", "description": "Check only this MCP server."}}}
_EMPTY = {"type": "object", "properties": {}}
_START = {"type": "object", "properties": {
    "server": {"type": "string", "description": "The configured MCP server name."},
    "tool": {"type": "string", "description": "The server tool to start."},
    "arguments": {"type": "object", "description": "Arguments for the server tool."}}, "required": ["server", "tool"]}
TASK_TOOLS = (
    ("list_task_servers", "List MCP servers that offer Tasks, their tools, and why other servers were skipped.", _SERVERS),
    ("start_task", "Ask the user to approve the server, tool and arguments, then start the tool. Returns its immediate result or a local task ID.", _START),
    ("list_tasks", "List tasks started in this session and their latest status.", _EMPTY),
    ("get_task", "Check a task's status and whether it needs input.", _TASK),
    ("provide_task_input", "Put the task's pending questions to the user in Hermes and send their submitted answers. Supply only the task ID.", _TASK),
    ("get_task_result", "Read a finished task's result as returned by the server.", _TASK),
    ("cancel_task", "Ask the user before requesting cancellation of a task started in this session.", _TASK),
)


class Turns:
    """Which sessions have a turn running. Hermes queues a message sent during one, so a task notice
    waits for its end; by then the turn may have read the result itself."""
    LONGEST = 600  # Hermes reports no end for a turn that failed outright.

    def __init__(self, running=None):
        self._running = dict(running or {})
        self._lock = Lock()

    def began(self, key, turn_id):
        """A session runs one turn at a time, so the newest replaces any other."""
        if key and turn_id:
            with self._lock:
                self._running[key] = turn_id, time.monotonic()

    def ended(self, turn_id):
        """The session whose turn this was. A subagent's turn is none."""
        with self._lock:
            for key, (running, _) in self._running.items():
                if turn_id and running == turn_id:
                    del self._running[key]
                    return key
        return None

    def busy(self, key):
        with self._lock:
            running = self._running.get(key)
        return running is not None and time.monotonic() - running[1] < self.LONGEST

    def snapshot(self):
        with self._lock:
            return dict(self._running)


def tell_turn(child, busy):
    """Lets a session's helper know that a turn began or ended. A helper that is gone needs no word."""
    try:
        child.request("turn", {"busy": busy}, timeout=5)
    except Exception:  # noqa: BLE001 - the notice is only held or sent at another time
        pass


def task_model_handler(name, dispatch):
    def handle(args, **turn):
        if not isinstance(args, dict):
            return "Expected an object of tool arguments."
        form = None
        if name in ("start_task", "provide_task_input", "cancel_task"):
            try:
                try:
                    from tools.mcp.elicitation_form import current_form_asker
                except ImportError:  # Hermes 0.23.4
                    from tools.mcp_elicitation_form import current_form_asker
                form = current_form_asker()
            except ImportError:
                pass
            if not callable(form):
                return "Hermes has no user question surface for this call. Nothing was sent."
        return dispatch(name, args, form, turn)
    return handle


def form_pages(message):
    """Fit the gateway's chooser at 80x24, allowing two columns for wide characters."""
    rows = []
    for line in message.split("\n"):
        row, width = "", 0
        for ch in line:
            columns = 1 if ord(ch) < 0x1100 else 2
            if width + columns > 64:
                rows.append(row)
                row, width = "", 0
            row += ch
            width += columns
        rows.append(row)
    return ["\n".join(rows[i:i + 10]) for i in range(0, len(rows), 10)]


def form_answer(form, message, choices):
    try:
        pages = form_pages(message)
        for index, page in enumerate(pages, 1):
            final = index == len(pages)
            options = choices if final else ["Decline", "Show the rest"]
            title = f"Part {index} of {len(pages)}\n" if len(pages) > 1 else ""
            # Keep tool arguments literal in Markdown viewers, including embedded fences.
            literal = ("".join("\\" + ch if ch in string.punctuation else ch for ch in page)
                       if "```" in page else "```\n" + page + "\n```")
            response = form([{"qid": "task", "question": _servers.shown(title + literal),
                              "choices": options, "choices_offered": options, "multi_select": False}])
            if not isinstance(response, dict) or response.get("outcome") != "submitted":
                return None
            answer = response["answers"].get("task")
            if final:
                return answer if isinstance(answer, str) and (options is None or answer in options) else None
            if answer != "Show the rest":
                return None
    except Exception:
        pass
    return None


def task_decision(question, args, typed, command, slash_choice, form):
    kind, message = question["kind"], question["message"]
    choices = ["Decline", "Approve"]
    unsent = {"unavailable": "No answer was submitted."}
    if kind == "input":
        field = question.get("textField")
        if form is not None:
            takes = question.get("textFormat")
            hint = ("Enter your answer to send it." + (f" It has to be {takes}." if takes else "") if field else
                    "Enter a JSON object matching these fields to send your answer.\n" + json.dumps(question["schema"]))
            value = form_answer(form, message + "\n\n" + hint, None)
            if not value:  # Hermes also submits an empty string when a field is skipped.
                return unsent
            if field:
                return {"action": "accept", "content": {field: value}}
            try:
                typed = json.loads(value)
            except ValueError:
                return {"unavailable": "The answer must be a JSON object."}
            if not isinstance(typed, dict):
                return {"unavailable": "The answer must be a JSON object."}
            return {"action": "accept", "content": typed}

        if isinstance(typed, str):
            if typed.lstrip().startswith("{"):
                try:
                    typed = json.loads(typed)
                except ValueError:
                    typed = None
            elif field:
                typed = {field: typed}
        if "task" not in args:  # The server asked before it created the task.
            return {"unavailable": f"/{command} start can't show this question; ask for the task in the chat instead"}
        if not isinstance(typed, dict):
            return {"unavailable": f'{message}\n{json.dumps(question["schema"])}\n'
                    f'Use /{command} input {args["task"]} ' +
                    ('followed by your answer or a JSON object.' if field else 'followed by a JSON object.')}
        message += "\nYour answer: " + json.dumps(typed, ensure_ascii=True)
    if form is None:
        try:
            choice = slash_choice(_servers.shown(message, 6000), choices)
        except Exception:
            choice = None
    else:
        choice = form_answer(form, message, choices)
    if choice != "Approve":
        # The shared client transmits a decline/cancel response to a task question.
        # Dismissing the local prompt leaves that question pending upstream.
        if kind != "start":
            return unsent
        return {"action": "decline" if choice == "Decline" else "cancel"}
    return {"action": "accept", "content": typed if kind == "input" else {
        "decision": "start" if kind == "start" else "accept"}}


def cancel_approved(task, form):
    return form_answer(form, f"Ask the server to cancel task {json.dumps(task)}?", ["Decline", "Approve"]) == "Approve"
