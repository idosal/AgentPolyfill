"""Exercise the installed Pi, OpenCode or Copilot client against a deterministic loopback model."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import shutil
import sqlite3
import subprocess
import threading
import time
from uuid import uuid4


def exercise(host, binary, root, work, socket, code, db, app, tool, caption, tool_args=None):
    profile = work / host
    profile.mkdir()
    node = shutil.which("node")
    route = [node, str(root / "host-channel.mjs"), socket, host]
    state = {"steps": [], "errors":[]}
    def completion(body):
        names = [entry["function"]["name"] for entry in body.get("tools", [])]
        if not any(name.endswith("imessage_pair") for name in names):
            return None, "iMessage preview"
        steps = state["steps"]
        previous = [m["content"] for m in body["messages"] if m["role"] == "tool"]
        last = previous[-1] if previous else None
        if isinstance(last, list):
            last = " ".join(row.get("text","") for row in last)
        def detail():
            start = last.index("{")
            return json.JSONDecoder().raw_decode(last[start:])[0]
        if len(steps) == 0:
            name, args = "imessage_pair", {"code":code}
        elif len(steps) == 1:
            paired = detail()
            state["grant"] = paired["grant"]
            if host == "pi":
                name, args = "watch_event", {"server":"messages","event":"imessage.received","arguments":{"watch":paired["watch"]}}
            else:
                with sqlite3.connect(db) as conn:
                    row = conn.execute("INSERT INTO message VALUES(?,?,NULL,?,0,0,'iMessage',1,NULL)",
                        (str(uuid4()), "Show my " + app + ".", int((time.time()-978307200)*1e9)))
                    conn.execute("INSERT INTO chat_message_join VALUES(1,?)", (row.lastrowid,))
                time.sleep(1.4)
                name, args = "imessage_receive", {"grant":state["grant"]}
        elif steps[-1] == "watch_event":
            if not state.get("armed"):
                assert last and "Watching messages / imessage.received" in last
                state["armed"] = True
                return None, "Watching for the incoming message."
            assert "[mcp-events]" in json.dumps(body["messages"][-1]), "Expected a real extension wake."
            name, args = "imessage_receive", {"grant":state["grant"]}
        elif steps[-1] == "imessage_receive" and detail().get("message") is None and steps.count("imessage_receive") < 8:
            time.sleep(.4)
            name, args = "imessage_receive", {"grant":state["grant"]}
        elif steps[-1] == "imessage_receive":
            incoming = detail()
            assert incoming["text"] == "Show my " + app + "."
            state["turn"] = {"message":incoming["message"],"grant":state["grant"]}
            name, args = "app_" + tool, {**state["turn"],"arguments":tool_args or {}}
        elif steps[-1] == "app_" + tool:
            if app == "budget":
                assert "Budget" in last or "budget" in last, "Missing original tool output"
            name, args = "imessage_reply", {**state["turn"],"text":caption}
        else:
            assert detail()["status"] == "submitted"
            state["done"] = True
            return None, caption
        matches = [n for n in names if n.endswith(name) or n.endswith(name.replace("-","_"))]
        assert len(matches) == 1, (name, names)
        steps.append(name)
        return {"id":"call_"+str(len(steps)), "type":"function","function":{"name":matches[0],"arguments":json.dumps(args)}}, None
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass
        def do_GET(self):
            self.send_response(200); self.send_header("Content-Type", "application/json"); self.end_headers()
            self.wfile.write(b'{"object":"list","data":[{"id":"local","object":"model","owned_by":"fixture"}]}')
        def do_POST(self):
            try:
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                tool_call, text = completion(body)
                stop = "tool_calls" if tool_call else "stop"
                delta = {"role":"assistant", **({"tool_calls":[{"index":0, **tool_call}]} if tool_call else {"content":text})}
                base = {"id":"chatcmpl-imessage","created":int(time.time()),"model":"local"}
                self.send_response(200)
                if body.get("stream"):
                    self.send_header("Content-Type","text/event-stream"); self.end_headers()
                    for part, reason in [(delta,None),({},stop)]:
                        chunk = {**base,"object":"chat.completion.chunk","choices":[{"index":0,"delta":part,"finish_reason":reason}]}
                        self.wfile.write(("data: "+json.dumps(chunk)+"\n\n").encode())
                    self.wfile.write(b"data: [DONE]\n\n")
                else:
                    self.send_header("Content-Type","application/json");self.end_headers()
                    self.wfile.write(json.dumps({**base,"object":"chat.completion","choices":[{"index":0,"message":delta,"finish_reason":stop}]}).encode())
            except Exception as exc:
                state["errors"].append(type(exc).__name__ + " " + str(exc)[:200])
                self.send_error(500)
    model = ThreadingHTTPServer(("127.0.0.1",0), Handler)
    thread = threading.Thread(target=model.serve_forever, daemon=True); thread.start()
    endpoint = "http://127.0.0.1:" + str(model.server_port) + "/v1"
    env = {"PATH":os.environ["PATH"], "HOME":str(profile), "TMPDIR":str(work),
           "XDG_CONFIG_HOME":str(profile/"config"),"XDG_CACHE_HOME":str(profile/"cache"),"XDG_DATA_HOME":str(profile/"data"),
           "XDG_STATE_HOME":str(profile/"state"), "CI":"1","NO_COLOR":"1"}
    prompt = "Receive the pending iMessage, use its app tool, and send your answer through Messages."
    if host == "pi":
        env.update(PI_CODING_AGENT_DIR=str(profile), PI_SKIP_VERSION_CHECK="1")
        (profile/"mcp.json").write_text(json.dumps({"mcpServers":{"messages":{"command":node,"args":route[1:],"exposure":"direct"}}}))
        (profile/"models.json").write_text(json.dumps({"providers":{"fixture":{"baseUrl":endpoint,"api":"openai-completions",
            "apiKey":"fixture-only","models":[{"id":"local","name":"Local"}]}}}))
        args = [node, str(root / "test/pi-wake.mjs"), str(Path(shutil.which(binary) or binary).resolve()),
                str(profile), str(db), app, caption]
    elif host == "copilot":
        env.update(COPILOT_HOME=str(profile), COPILOT_PROVIDER_BASE_URL=endpoint, COPILOT_PROVIDER_TYPE="openai",
                   COPILOT_PROVIDER_API_KEY="fixture-only", COPILOT_PROVIDER_WIRE_API="completions", COPILOT_MODEL="local",
                   COPILOT_CLI_TELEMETRY_OPTOUT="true")
        conf = {"mcpServers":{"messages":{"type":"local","command":node,"args":route[1:],"tools":["*"]}}}
        args = [binary, "-p", prompt, "--model","local","--disable-builtin-mcps", "--additional-mcp-config",json.dumps(conf),
                "--allow-tool", "messages", "--no-auto-update"]
    else:
        env.update(OPENCODE_DISABLE_MODELS_FETCH="true", OPENCODE_DISABLE_AUTOUPDATE="true",
                   OPENCODE_CONFIG_CONTENT=json.dumps({"provider":{"fixture":{"npm":"@ai-sdk/openai-compatible","name":"Fixture",
                       "options":{"baseURL":endpoint,"apiKey":"fixture-only"},"models":{"local":{"name":"Local"}}}},
                       "mcp":{"messages":{"type":"local","command":route}}}))
        args = [binary,"run","--model","fixture/local",prompt]
    try:
        with (work/(host+"-host.log")).open("w") as output:
            proc = subprocess.run(args,env=env,cwd=profile,stdout=output,stderr=subprocess.STDOUT,timeout=80)
        if state["errors"] or not state.get("done") or proc.returncode:
            raise RuntimeError(f"{host} failed at {state['steps']}, {state['errors']}. See the private host log.")
        print("PASS real "+host+" model/tool/reply loop via local fixture model: "+", ".join(state["steps"]),flush=True)
    finally:
        model.shutdown(); model.server_close()
