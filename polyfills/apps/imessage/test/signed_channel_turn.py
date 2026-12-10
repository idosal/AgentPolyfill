"""Drive a signed-in CLI against the isolated Messages channel and record only tool names."""
import json
import os
from pathlib import Path
import shutil
import sqlite3
import subprocess
import sys
from threading import Lock, Thread
import time
from uuid import uuid4


def relay(work):
    # Keep enrollment, grants and the private broker socket entirely on this Mac.
    cfg = json.loads((work/"local-test-route.json").read_text())
    db, caption, command = cfg["db"], cfg["caption"], cfg["command"]
    bindings = {"code":cfg["code"]}
    pending = {}
    child = subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE)
    output_lock = Lock()
    def send(line):
        with output_lock:
            sys.stdout.buffer.write(line)
            sys.stdout.buffer.flush()
    def forward_requests():
        try:
            for line in sys.stdin.buffer:
                message = json.loads(line)
                if cfg.get("idle") and message.get("method") == "events/poll":
                    args = message["params"]["arguments"]
                    if args.get("watch") == "fixture-watch":
                        args["watch"] = (work / "private-watch").read_text()
                        line = (json.dumps(message)+"\n").encode()
                if message.get("method") == "tools/call":
                    params = message["params"]
                    pending[message["id"]] = params["name"]
                    with (work/"host-requests.jsonl").open("a") as log:
                        print(json.dumps([params["name"],sorted(params.get("arguments", {}))]),file=log)
                    invalid = None
                    for key in ("code","grant","message"):
                        if key in params.get("arguments", {}):
                            # The Events helper delivers the broker's real opaque message reference.
                            # Its use still requires the grant and the owning agent session.
                            if cfg.get("idle") and key == "message" and params["arguments"][key] != "fixture-message":
                                continue
                            if params["arguments"][key] != "fixture-"+key or key not in bindings:
                                invalid = key
                                break
                            params["arguments"][key] = bindings[key]
                    if invalid:
                        pending.pop(message["id"], None)
                        text = ("Call imessage_receive with only the paired grant to obtain a message ID."
                                if invalid == "message" else "Use the reference returned for this conversation.")
                        error = {"jsonrpc":"2.0","id":message["id"],"result":{"isError":True,
                                 "content":[{"type":"text","text":text}]}}
                        send((json.dumps(error)+"\n").encode())
                        continue
                    line = (json.dumps(message)+"\n").encode()
                child.stdin.write(line)
                child.stdin.flush()
        finally:
            child.stdin.close()
    Thread(target=forward_requests, daemon=True).start()
    try:
        for line in child.stdout:
            message = json.loads(line)
            name = pending.pop(message.get("id"), None)
            if name and "result" in message and not message["result"].get("isError"):
                if name in ("imessage_pair","imessage_receive"):
                    block = message["result"]["content"][0]
                    result = json.loads(block["text"])
                    for key in ("grant","watch","message"):
                        if result.get(key):
                            bindings[key] = result[key]
                            if cfg.get("idle") and key == "watch":
                                (work / "private-watch").write_text(result[key])
                            result[key] = "fixture-" + key
                    block["text"] = json.dumps(result)
                    line = (json.dumps(message)+"\n").encode()
                with (work / "host-tool-names.jsonl").open("a") as log:
                    print(json.dumps(name), file=log)
                if name == "imessage_pair" and not cfg.get("idle"):
                    with sqlite3.connect(db) as conn:
                        row = conn.execute("INSERT INTO message VALUES(?,?,NULL,?,0,0,'iMessage',1,NULL)",
                            (str(uuid4()), "Show my budget. Reply exactly: " + caption, int((time.time()-978307200)*1e9)))
                        conn.execute("INSERT INTO chat_message_join VALUES(1,?)", (row.lastrowid,))
                    time.sleep(1.4)  # Give the official channel time to emit the new fixture row.
            send(line)
    finally:
        if child.poll() is None: child.terminate()
        child.wait()


def exercise(host, binary, root, work, socket, code, db, caption, *, editor=False):
    project = work / ("cursor-receiver-" + work.name if editor else "workspace")
    project.mkdir(mode=0o700)
    name = "messagesqa" + uuid4().hex[:8]
    tools = ["imessage_pair", "imessage_receive", "app_get-budget-data", "imessage_reply"]
    route = work/"local-test-route.json"
    with open(route,"x",opener=lambda path, flags: os.open(path,flags,0o600)) as out:
        json.dump({"db":str(db),"caption":caption,"code":code,
                   "command":[shutil.which("node"),str(root/"host-channel.mjs"),socket,host]},out)
    entry = {"command":sys.executable, "args":[str(Path(__file__).resolve()), str(work)]}
    config = None
    if host in ("cursor", "antigravity"):
        config = project / (".cursor/mcp.json" if host == "cursor" else ".agents/mcp_config.json")
        config.parent.mkdir()
        config.write_text(json.dumps({"mcpServers":{name:entry}}))
    prompt = (f"Use only {name} tools. Run these four calls in order. This is an isolated fixture with synthetic aliases. "
              '1. imessage_pair {"code":"fixture-code"}. '
              '2. imessage_receive with ONLY the grant returned by pair. Omit message entirely. Read its requested caption and message ID. '
              '3. app_get-budget-data exactly once using the returned grant, received message ID and empty arguments. '
              '4. imessage_reply with that same grant and message ID, and text equal to the requested caption. '
              'If receive asks for different arguments, correct them. Do not repeat the app tool or reply. No shell, files, or other connectors.')
    env = {**os.environ, "NO_COLOR":"1"}
    if host == "cursor" and editor:
        # Open only this disposable workspace. The operator uses Cursor's existing
        # account and its normal project-level MCP approval dialog.
        subprocess.run([binary,"--classic","--new-window",str(project)],check=True,timeout=30)
        (work/"editor-prompt.txt").write_text(prompt)
        try:
            deadline = time.monotonic()+1200
            while time.monotonic()<deadline and not (work/"provider.jsonl").is_file():
                time.sleep(.25)
            if not (work/"provider.jsonl").is_file():
                raise RuntimeError("Cursor editor did not submit a native reply")
            print("PASS native Cursor editor submitted its Budget reply.",flush=True)
            return
        finally:
            route.unlink(missing_ok=True)
            config.unlink(missing_ok=True)
    elif host == "cursor":
        permissions = {"allow":["Mcp(" + name + ":" + t + ")" for t in tools],
                       "deny":["Shell(*)","Read(*)","Write(*)","WebFetch(*)"]}
        (config.parent / "cli.json").write_text(json.dumps({"permissions":permissions}))
        subprocess.run([binary,"mcp","enable",name],cwd=project,env=env,check=True,
                       stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,timeout=20)
        command = [binary,"-p","--trust","--sandbox","enabled","--output-format","json",prompt]
    elif host == "opencode":
        route_args = [entry["command"], *entry["args"]]
        env.update(HOME=str(project), XDG_DATA_HOME=str(project/"data"), XDG_CACHE_HOME=str(project/"cache"),
                   XDG_CONFIG_HOME=str(project/"config"), XDG_STATE_HOME=str(project/"state"),
                   OPENCODE_DISABLE_AUTOUPDATE="true", OPENCODE_CONFIG_CONTENT=json.dumps({
                       "mcp":{name:{"type":"local","command":route_args}},
                       "permission":{"*":"deny", name + "_*":"allow"}}))
        model = os.environ.get("MCP_TEST_OPENCODE_MODEL", "opencode/big-pickle")
        if model.startswith("ollama/"):
            settings = json.loads(env["OPENCODE_CONFIG_CONTENT"])
            settings["provider"] = {"ollama":{"npm":"@ai-sdk/openai-compatible","name":"Ollama",
                "options":{"baseURL":"http://127.0.0.1:11434/v1","apiKey":"local"},
                "models":{model.split("/",1)[1]:{"name":"Local receiver test"}}}}
            env.update(OPENCODE_CONFIG_CONTENT=json.dumps(settings), OPENCODE_DISABLE_MODELS_FETCH="true")
        command = [binary, "run", "--model", model,
                   "--format", "json", prompt]
    elif host == "copilot":
        config_json = json.dumps({"mcpServers":{name:{"type":"local",**entry,"tools":tools}}})
        command = [binary, "-p", prompt, "--disable-builtin-mcps", "--additional-mcp-config", config_json,
                   "--allow-tool",name,"--deny-tool","shell","--deny-tool","write","--no-auto-update"]
    else:
        settings = {"permissions":{"allow":["mcp(" + name + "/" + t + ")" for t in tools],
                                   "deny":["command(*)","read_file(*)","write_file(*)","execute_url(*)"]}}
        command = [binary,"--sandbox","--disable-slash-commands","--settings",json.dumps(settings),
                   "--print-timeout","130s","--output-format","json","--print",prompt]
    try:
        with (work/"model-host.log").open("w") as output:
            proc = subprocess.run(command, cwd=project, env=env, stdin=subprocess.DEVNULL, stdout=output,
                                  stderr=subprocess.STDOUT, timeout=150)
    finally:
        route.unlink(missing_ok=True)
        if host == "cursor":
            subprocess.run([binary,"mcp","disable",name],cwd=project,env=env,check=True,
                           stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,timeout=20)
    trace = work/"host-tool-names.jsonl"
    calls = [json.loads(line) for line in trace.read_text().splitlines()] if trace.exists() else []
    if proc.returncode or any(t not in calls for t in tools) or calls.count(tools[2]) != 1:
        raise RuntimeError(f"{host} signed-in turn exit {proc.returncode}, successful tools {calls}")
    print("PASS " + host + " native model turn through the isolated official channel", flush=True)


if __name__ == "__main__":
    relay(Path(sys.argv[1]))
