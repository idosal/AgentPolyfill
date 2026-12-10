"""Run the real Codex or T3 CLI against a deterministic loopback Responses provider."""
import json
import os
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import shutil
import signal
import socket as net
import sqlite3
import subprocess
import threading
import time
from uuid import uuid4


def signed_in_turn(binary, root, work, socket, code, db, caption, tool_name, request):
    project = work / "codex-test-project"
    project.mkdir(mode=0o700)
    allowed = ("imessage_pair", "imessage_receive", "app_" + tool_name, "imessage_reply")
    tools = ", ".join(name + '={approval_mode="approve"}' for name in allowed)
    server = ("{command=" + json.dumps(shutil.which("node")) + ",args=" +
              json.dumps([str(root / "host-channel.mjs"), socket, "codex"]) + ",tools={" + tools + "}}")
    command = [binary, "exec", "--ignore-user-config", "--ignore-rules", "--ephemeral",
               "--skip-git-repo-check", "--sandbox", "read-only", "--json", "--disable", "apps",
               "-c", 'projects={' + json.dumps(str(project)) + '={trust_level="trusted"}}',
               "-c", "mcp_servers.messages=" + server]
    prompt = ("Use only the messages MCP connector. Pair this test session with the one-use code " + code +
              ". Poll imessage_receive for the incoming message, follow its request and submit your answer with imessage_reply. "
              "Do not display any connector credentials. When the reply has been submitted, finish.")
    events = work / "codex-events.jsonl"
    with events.open("w") as output, (work / "model-host.log").open("w") as log:
        proc = subprocess.Popen([*command, "-"], cwd=project, stdin=subprocess.PIPE, stdout=output, stderr=log, text=True)
        try:
            proc.stdin.write(prompt)
            proc.stdin.close()
            sent = False
            deadline = time.monotonic() + 140
            while proc.poll() is None and time.monotonic() < deadline:
                if not sent:
                    for line in events.read_text().splitlines():
                        try:
                            event = json.loads(line)
                        except ValueError:
                            continue
                        item = event.get("item", {})
                        if event.get("type") == "item.completed" and item.get("tool") == "imessage_pair" and item.get("status") == "completed":
                            prompt = request + " and send this exact reply in this chat: " + caption
                            with sqlite3.connect(db) as connection:
                                row = connection.execute("INSERT INTO message VALUES(?,?,NULL,?,0,0,'iMessage',1,NULL)",
                                                         (str(uuid4()), prompt, int((time.time() - 978307200) * 1e9)))
                                connection.execute("INSERT INTO chat_message_join VALUES(1,?)", (row.lastrowid,))
                            sent = True
                            break
                time.sleep(.2)
            if proc.poll() != 0 or not sent or not (work / "provider.jsonl").exists():
                raise RuntimeError("The signed-in Codex session did not complete the fictional app reply. See the private host log.")
        finally:
            if proc.poll() is None:
                proc.terminate()
                try:
                    proc.wait(timeout=6)
                except subprocess.TimeoutExpired:
                    proc.kill()
                    proc.wait()
    completed = [entry["item"] for line in events.read_text().splitlines()
                 if (entry := json.loads(line)).get("type") == "item.completed"]
    calls = [item for item in completed if item.get("type") == "mcp_tool_call"]
    assert all(item.get("server") == "messages" and item.get("status") == "completed" for item in calls)
    names = [item["tool"] for item in calls]
    assert names[0] == "imessage_pair" and names[-2:] == ["app_" + tool_name, "imessage_reply"]
    assert names[1:-2] and all(name == "imessage_receive" for name in names[1:-2])
    print("PASS signed-in Codex selected " + tool_name + " and submitted the requested iMessage reply.", flush=True)


def result_fields(value):
    # Codex versions represent MCP content as either JSON text or content blocks.
    if isinstance(value, str):
        try:
            return result_fields(json.loads(value))
        except ValueError:
            return {}
    if isinstance(value, list):
        return next((fields for row in value if (fields := result_fields(row))), {})
    if isinstance(value, dict):
        if any(key in value for key in ("grant", "message", "status")):
            return value
        return result_fields(value.get("content", value.get("text")))
    return {}


def exercise(host, binary, root, work, socket, code, db, app, tool, caption, tool_args, idle=False):
    profile = work / "codex-model"
    project = work / "project"
    profile.mkdir(mode=0o700)
    project.mkdir()
    steps = []
    turn = {}
    done = threading.Event()
    errors = []

    ready = threading.Event()
    watch_key = None
    remote = "unix://" + str(work / "codex.sock")
    def inject():
        with sqlite3.connect(db) as conn:
            row = conn.execute("INSERT INTO message VALUES(?,?,NULL,?,0,0,'iMessage',1,NULL)",
                (str(uuid4()), "Show my " + app + ".", int((time.time()-978307200)*1e9)))
            conn.execute("INSERT INTO chat_message_join VALUES(1,?)", (row.lastrowid,))
    def answer(text):
        return {"type":"message","role":"assistant","content":[{"type":"output_text","text":text,"annotations":[]}]}
    def next_call(request):
        nonlocal watch_key
        inputs = request["input"]
        if sum(row.get("type") == "tool_search_call" for row in inputs) > 12:
            raise RuntimeError("Model could not discover the connector tool")
        latest = next((row["output"] for row in reversed(inputs) if row.get("type") == "function_call_output"), None)
        previous = steps[-1] if steps else None
        server_name = "messages"
        if idle and "Unpaired observer session." in str(inputs):
            return answer("Idle.")
        if previous is None:
            name, args = "imessage_pair", {"code": code}
        elif previous == "imessage_pair":
            if idle and "grant" not in turn and "grant" not in result_fields(latest):
                # A background title/completion can arrive without the outstanding tool's result.
                return answer("Waiting.")
            if "grant" not in turn:
                paired = result_fields(latest)
                turn["grant"] = paired["grant"]
                watch_key = paired["watch"]
                if not idle: inject()
            if idle:
                server_name = "events"
                name, args = "watch_event", {"server":"messages","event":"imessage.received","arguments":{"watch":watch_key}}
            else:
                name, args = "imessage_receive", turn.copy()
        elif previous == "watch_event":
            if not ready.is_set():
                assert "Watching" in str(latest), "Events helper did not arm watch"
                ready.set()
                return answer("Watching.")
            assert "[mcp-events]" in str(inputs), "Expected an unsolicited queue turn"
            name, args = "imessage_receive", turn.copy()
        elif previous == "imessage_receive":
            incoming = result_fields(latest)
            if incoming.get("message"):
                assert incoming["text"] == "Show my " + app + "."
                turn["message"] = incoming["message"]
                name, args = "app_" + tool, {**turn, "arguments": tool_args}
            else:
                assert steps.count(previous) < 12
                time.sleep(.4)
                name, args = previous, turn.copy()
        elif previous == "app_" + tool:
            assert latest
            if tool == "get-budget-data":
                assert "Budget Allocator Configuration" in str(latest)
            name, args = "imessage_reply", {**turn, "text": caption}
        else:
            assert result_fields(latest)["status"] == "submitted"
            done.set()
            return {"type": "message", "role": "assistant", "content": [{"type": "output_text", "text": caption, "annotations": []}]}
        tools = list(request.get("tools", []))
        for row in inputs:
            if row.get("type") == "tool_search_output":
                tools.extend(row.get("tools", []))
        args_json = json.dumps(args)
        for group in tools:
            for item in group.get("tools", [group]):
                candidate = item.get("name", "")
                if candidate in (name, name.replace("-", "_"), "mcp__" + server_name + "__" + name, "mcp__" + server_name + "__" + name.replace("-", "_")):
                    steps.append(name)
                    namespace = {"namespace": group["name"]} if group.get("type") == "namespace" else {}
                    return {"type": "function_call", "name": item["name"], "arguments": args_json, **namespace}
        return {"type": "tool_search_call", "execution": "client", "arguments": {"query": server_name + " " + name}}

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def do_GET(self):
            self.send_response(200)
            self.end_headers()
            self.wfile.write(b'{"data":[],"models":[]}')

        def do_POST(self):
            try:
                request = json.loads(self.rfile.read(int(self.headers["content-length"])))
                item = next_call(request)
            except Exception as error:
                with (work/"fixture-errors.jsonl").open("a") as out:
                    print(json.dumps({"caller":request.get("instructions","")[:160],"items":[(x.get("role"),x.get("type")) for x in request.get("input",[]) if isinstance(x,dict)][-6:],"tools":len(request.get("tools",[]))}),file=out)
                errors.append(type(error).__name__ + " " + (str(error) if isinstance(error, KeyError) else "") + " after " + str(steps[-1:]))
                self.send_error(500)
                return
            key = uuid4().hex
            item.update(id="item_" + key, status="completed")
            if item["type"] != "message":
                item["call_id"] = "call_" + key
            response = {"id": "resp_" + key, "object": "response", "model": request["model"], "output": [], "status": "in_progress"}
            self.send_response(200)
            self.send_header("content-type", "text/event-stream")
            self.end_headers()

            def send(kind, **data):
                self.wfile.write(("data: " + json.dumps({"type": kind, **data}) + "\n\n").encode())
                self.wfile.flush()
            send("response.created", response=response)
            initial = item.copy()
            if item["type"] == "function_call":
                initial["arguments"] = ""
            if item["type"] == "message":
                initial["content"] = []
            send("response.output_item.added", output_index=0, item=initial)
            if item["type"] == "function_call":
                send("response.function_call_arguments.delta", output_index=0, item_id=item["id"], delta=item["arguments"])
            if item["type"] == "message":
                send("response.output_text.delta", output_index=0, content_index=0, item_id=item["id"], delta=item["content"][0]["text"])
            send("response.output_item.done", output_index=0, item=item)
            send("response.completed", response={**response, "status": "completed", "output": [item],
                "usage": {"input_tokens": 10, "output_tokens": 10, "total_tokens": 20}})

    model = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=model.serve_forever, daemon=True).start()
    node = shutil.which("node")
    config = f'''model = "gpt-5.5"
model_provider = "fixture"
cli_auth_credentials_store = "file"
analytics.enabled = false
[model_providers.fixture]
name = "Local receiver test"
base_url = "http://127.0.0.1:{model.server_port}/v1"
wire_api = "responses"
[projects.{json.dumps(str(project))}]
trust_level = "trusted"
[mcp_servers.messages]
command = {json.dumps(node)}
args = {json.dumps([str(root / "host-channel.mjs"), socket, host])}
'''
    for name in ("imessage_pair", "imessage_receive", "app_" + tool, "imessage_reply"):
        config += f'[mcp_servers.messages.tools.{json.dumps(name)}]\napproval_mode = "approve"\n'
    if idle:
        config = config.replace('model = "gpt-5.5"', 'model = "gpt-6.2-sol"')
        helper = root.parents[1] / "events/codex/plugin/dist/helper.js"
        config += f'\n[mcp_servers.events]\ncommand = {json.dumps(node)}\nargs = {json.dumps([str(helper)])}\n'
        config += f'[mcp_servers.events.env]\nCODEX_HOME = {json.dumps(str(profile))}\nMCP_EVENTS_SERVERS = "messages"\nMCP_EVENTS_CODEX_REMOTE = {json.dumps(remote)}\n'
        config += '[mcp_servers.events.tools.watch_event]\napproval_mode = "approve"\n'
    (profile / "config.toml").write_text(config)
    (profile / "auth.json").write_text('{"auth_mode":"apikey","OPENAI_API_KEY":"fixture-only"}')
    env = {"HOME": str(profile), "CODEX_HOME": str(profile), "TMPDIR": os.environ.get("TMPDIR", str(work)),
           "PATH": os.environ["PATH"], "SHELL": "/bin/sh", "CI": "1", "OTEL_SDK_DISABLED": "true"}
    prompt = "Read the incoming iMessage, call its app tool and send the result through the paired Messages connector."
    server = None
    try:
        with (work / "model-host.log").open("w") as log:
            if idle:
                from codex_idle import run_idle
                run_idle(binary, env, project, remote, ready.is_set, inject, done.is_set, log)
            elif host == "codex":
                command = [binary, "exec", "--skip-git-repo-check", "--sandbox", "read-only", prompt]
                subprocess.run(command, cwd=project, env=env, stdin=subprocess.DEVNULL, stdout=log, stderr=log, timeout=70, check=True)
            else:
                t3home = work / "t3"
                settings = t3home / "userdata/settings.json"
                settings.parent.mkdir(parents=True)
                settings.write_text(json.dumps({"providerInstances": {"codex": {"driver": "codex", "enabled": True,
                    "displayName": "Codex", "config": {"setupMode": "existing", "binaryPath": shutil.which("codex"), "homePath": str(profile)}}}}))
                env.update(T3CODE_HOME=str(t3home), T3CODE_TELEMETRY_ENABLED="false", T3CODE_PORT_DISCOVERY="0")
                with net.socket() as listener:
                    listener.bind(("127.0.0.1", 0))
                    port = listener.getsockname()[1]
                server = subprocess.Popen([binary, "serve", "--host", "127.0.0.1", "--port", str(port), str(project)],
                    cwd=project, env=env, stdin=subprocess.DEVNULL, stdout=log, stderr=log, start_new_session=True)
                for _ in range(30):
                    ready = subprocess.run([binary, "project", "list"], cwd=project, env=env, capture_output=True, timeout=5)
                    if ready.returncode == 0:
                        break
                    if server.poll() is not None:
                        raise RuntimeError("T3 server exited before registration.")
                    time.sleep(.3)
                subprocess.run([binary, "project", "add", str(project)], cwd=project, env=env, stdout=log, stderr=log, timeout=10, check=True)
                reply = subprocess.run([binary, "thread", "start", "--provider", "codex", "--model", "gpt-5.5", "--wait",
                    str(project), prompt], cwd=project, env=env, capture_output=True, timeout=85, text=True, check=True)
                assert caption in reply.stdout
                thread_id = re.search(r"\bThread (mcp:[\w-]+)", reply.stderr + "\n" + reply.stdout).group(1)
                history = json.loads(subprocess.check_output([binary, "thread", "show", thread_id, "--json"],
                    cwd=project, env=env, stderr=log, timeout=10))
                assert history["thread"]["threadId"] == thread_id
                assert any(row["role"] == "assistant" and row["text"] == caption for row in history["messages"])
        if not done.is_set() or errors:
            raise RuntimeError(f"Model turn incomplete. Steps: {steps}. Errors: {errors[:2]}")
        print(f"PASS real {host} model-selected connector turn via loopback provider: " + ", ".join(steps), flush=True)
    finally:
        if server and server.poll() is None:
            os.killpg(server.pid, signal.SIGTERM)
            server.wait(timeout=10)
        model.shutdown()
        model.server_close()
