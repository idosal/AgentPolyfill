"""Run the registered Files command, its request handler and chooser without a Hermes installation."""
import json
import sys
from pathlib import Path
from queue import Empty, Queue
from threading import Event
from types import SimpleNamespace
from unittest.mock import patch

home = Path(sys.argv[1])
sys.path.insert(0, str(home))
import plugin

sys.modules["hermes_constants"] = SimpleNamespace(get_hermes_home=lambda: home)
sys.modules["gateway.session_context"] = SimpleNamespace(get_session_env=lambda *_: "session")
parts = json.load(sys.stdin)
assert plugin.QUESTION_WAIT == 9 * 60
YES, NO, MORE = "Approve this file call", "Do not call it", "Show the rest"
labels = {YES: "yes", NO: "no", MORE: "more", "unexpected": "other", None: "error"}


def observe(pages, answers, change=None, lapse=False, field="grant"):
    trace = [{"state": {"phase": "new", "called": False}}]
    reads = 0
    unchanged = True
    shown = []
    displaying, expired = Event(), Event()

    def step(action, *params, **state):
        observation = {"action": action, "state": state}
        if params:
            observation["params"] = params
        trace.append(observation)

    def toggle():
        nonlocal unchanged
        unchanged = not unchanged
        step("ChangeConfig", sameConfig=unchanged)

    def config():
        nonlocal reads
        reads += 1
        if reads == 2:
            step("CheckBefore", matchedBefore=unchanged)
        settings = {"servers": ["shop"]}
        shop = {"url": "https://example.org"}
        if not unchanged:
            if field == "grant":
                settings["servers"] = []
            elif field == "entry":
                shop["description"] = "new definition"
            else:
                settings[field] = "1"
        return {"plugins": {"entries": {"mcp-files": {"settings": settings}}}, "mcp_servers": {"shop": shop}}


    def ask(text, options):
        index = len(shown) + 1
        title = f"mcp-files (part {index} of {len(pages)})\n" if len(pages) > 1 else ""
        assert text == "```\n" + title + pages[index - 1] + "\n```", text
        assert options == [NO, YES if index == len(pages) else MORE], options
        shown.append(index)
        step("Show", index, page=index, shown=list(shown), offersYes=YES in options)
        if lapse and index == 1:
            displaying.set()
            assert expired.wait(2), "host did not return the lapse"
        if (index == 1 and change in ("during", "restored")) or (index == 2 and change == "restored"):
            toggle()
        answer = answers[index - 1]
        step("Answer", labels[answer], answer=labels[answer])
        if answer is None:
            raise ValueError("chooser closed")
        return answer

    class ReplyQueue(Queue):
        def get(self, block=True, timeout=None):
            if self.maxsize == 1:
                assert timeout == plugin.QUESTION_WAIT
                if lapse:
                    assert displaying.wait(2), "chooser did not open"
                    raise Empty
            return super().get(block, timeout)

        def put(self, item, *args, **kwargs):
            if self.maxsize == 1:
                # This is the production choose() result, recorded even if it arrives late.
                assert trace[-1]["action"] == "Answer"
                trace[-1]["state"]["decision"] = item["action"]
            return super().put(item, *args, **kwargs)

    class Helper:
        closed = False

        def __init__(self, _script, *, on_request, **kwargs):
            self.host = on_request
            ctx.helper = self

        def request(self, method, params, **kwargs):
            if method == "initialize":
                assert params == {"targets": []}
                return {}
            assert method == "call"
            assert "shop" in params["config"]["table"]["servers"]
            self.question = {"id": params["id"], "pages": pages}
            step("Open", len(pages), parts=len(pages))
            if change == "before":
                toggle()
            decision = self.host("ask", self.question)
            called = decision == {"action": "accept", "content": {"decision": "call"}}
            self.called = called
            if lapse:
                assert "nine minutes" in decision["unavailable"]
                step("Lapse", timedOut=True, closed=True, called=called)
                expired.set()
            elif change == "before":
                assert "changed" in decision["unavailable"]
                trace[-1]["state"].update(phase="refused", closed=True, called=called)
            else:
                step("Resolve", closed=True, called=called)
            return {"text": "finished", "sequence": 1, "targets": []}

        def close(self):
            self.closed = True

    ctx = SimpleNamespace(get_config=lambda k, default: ["shop"] if k == "servers" else default,
                          ask_choice=ask, register_tool=lambda **kw: None, register_command=lambda _, fn, **kw: setattr(ctx, "command", fn),
                          register_hook=lambda *_: SimpleNamespace(dispose=lambda: None),
                          on_unload=lambda fn: setattr(ctx, "unload", fn))
    with patch.dict("os.environ", {"MCP_FILES_OFF": "0"}), patch.object(plugin._servers, "raw_config", config), \
         patch.object(plugin._helper, "Helper", Helper), patch.object(plugin._helper, "find_node", return_value=("node", "")), \
         patch.object(plugin, "Queue", ReplyQueue):
        plugin.register(ctx)
        try:
            result = ctx.command("call shop orders")
            assert result == "finished", result
            expected = answers == [MORE] * (len(pages) - 1) + [YES] and change not in ("before", "during") and not lapse
            assert ctx.helper.called == expected
            assert reads == (2 if change == "before" or lapse else 3), reads
            assert len(shown) == len(answers)
            step("Return", phase="returned")
            # The real command has removed the ID. Another ask with it gets no chooser or grant.
            assert ctx.helper.host("ask", ctx.helper.question) == {"action": "cancel"}
            step("ReuseClosed", closed=True)
        finally:
            ctx.unload()
    return trace


traces = [observe(parts[:1], [YES]), observe(parts, [MORE, MORE, YES])]
for page in range(3):
    for stop in [NO, None, "unexpected"]:
        traces.append(observe(parts, [MORE] * page + [stop]))
traces.extend([
    observe(parts, [MORE, MORE, MORE]),  # continuation on the final page cancels
    observe(parts, [YES]),               # final label returned outside the offered choices
    observe(parts, [], change="before"),
    observe(parts, [MORE, MORE, YES], change="during"),
    observe(parts, [MORE, MORE, YES], change="restored"),
    observe(parts, [MORE, MORE, YES], lapse=True),
])
for field in ("dir", "max_mb", "origins", "connect_timeout_ms", "entry"):
    traces.append(observe(parts, [MORE, MORE, YES], change="during", field=field))
    traces.append(observe(parts, [], change="before", field=field))
traces.append(observe(parts, [MORE, YES]))
print(json.dumps(traces))
