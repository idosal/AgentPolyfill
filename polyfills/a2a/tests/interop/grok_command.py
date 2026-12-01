"""Exercise the exact generated Grok Command connector against an independent A2A Serve peer."""
import json
import subprocess
import sys
import time


def exercise(package, url, serve, env, count):
    setup = subprocess.run([sys.executable, str(package / "configure.py"), "grok-bot", "--name", "swatch",
                            "--url", url, "--serve-credentials", str(serve)], env=env, check=True,
                           capture_output=True, text=True)
    assert "Settings → Permissions → Always ask" in setup.stderr
    assert "swatch calls delegate, reply_to_agent, or cancel_delegation" in setup.stderr
    entry = json.loads(setup.stdout)
    command = [entry["command"], *entry["args"]]
    hello = {"protocolVersion": "2025-11-25", "capabilities": {}, "clientInfo": {"name": "test", "version": "1"}}

    def rpc(method, params):
        # Reconnect on every operation, just as a command host may do between turns.
        lines = [{"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": hello},
                 {"jsonrpc": "2.0", "method": "notifications/initialized"},
                 {"jsonrpc": "2.0", "id": 2, "method": method, "params": params}]
        result = subprocess.check_output(command, env=env, text=True, timeout=40,
                                         input="".join(json.dumps(line) + "\n" for line in lines))
        init, response = map(json.loads, result.splitlines())
        assert init["result"]["capabilities"] == {"tools": {}} and response["id"] == 2
        return response

    def call(name, **args):
        return rpc("tools/call", {"name": name, "arguments": {"destination": url, **args}})

    def data(reply):
        return json.loads(reply["result"]["content"][0]["text"])

    def wait(handle, status, previous=None):
        deadline = time.monotonic() + 30
        while time.monotonic() < deadline:
            view = data(call("check_delegation", delegation=handle))
            if view["status"] == status and (previous is None or view.get("question_id") != previous):
                return view
            time.sleep(0.2)
        raise AssertionError("Agent did not reach " + status)

    tools = rpc("tools/list", {})["result"]["tools"]
    assert {t["name"] for t in tools} == {"delegate", "check_delegation", "cancel_delegation", "reply_to_agent"}
    assert [t["name"] for t in tools if t["annotations"]["readOnlyHint"]] == ["check_delegation"]
    assert "error" in rpc("tasks/update", {})
    assert count() == 0  # setup, discovery and withholding a tool call send nothing
    task = data(call("delegate", message="Check the swatches and return their colors."))["delegation"]
    first = wait(task, "input_required")
    assert "first.txt" in first["prompt"] and "Allow once" in first["choices"]

    def answer(view):
        return call("reply_to_agent", delegation=task, question_id=view["question_id"],
                    prompt=view["prompt"], choice="Allow once")

    assert "result" in answer(first)
    second = wait(task, "input_required", first["question_id"])
    assert "second.txt" in second["prompt"] and "error" in answer(first)
    assert "result" in answer(second)
    assert wait(task, "completed")["artifact"][0]["text"] == "Artifact: BLUE GREEN"
    assert count() == 1
    print("Grok Command protocol: one delegation, two reviewed labels across reconnects, stale reply refused, BLUE GREEN returned.")
