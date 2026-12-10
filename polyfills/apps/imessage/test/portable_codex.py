"""Call the channel through two real, signed-out Codex app-server threads."""
import json
import os
import re
import shutil
import signal
import sqlite3
import subprocess
import time
from uuid import uuid4


def exercise(host, root, work, socket, code, db, app, tool, caption, tool_args=None):
    profile = work / "codex"
    profile.mkdir()
    node = shutil.which("node")
    config = "[mcp_servers.messages]\ncommand = " + json.dumps(node) + "\nargs = " + json.dumps(
        [str(root / "host-channel.mjs"), socket, host]) + "\n"
    helper = root.parents[1] / "events/codex/plugin/dist/helper.js"
    config += "[mcp_servers.events]\ncommand = " + json.dumps(node) + "\nargs = " + json.dumps([str(helper)]) + "\n"
    config += "[mcp_servers.events.env]\nCODEX_HOME = " + json.dumps(str(profile)) + '\nMCP_EVENTS_SERVERS = "messages"\n'
    # The real Events helper should collect the occurrence. Keep its wake command local and inert.
    config += 'MCP_EVENTS_CODEX_BIN = "/usr/bin/true"\n'
    (profile / "config.toml").write_text(config)
    args = ["codex", "app-server", "-c", 'model_provider="localtest"', "-c", 'model_providers.localtest.name="Test"',
            "-c", 'model_providers.localtest.base_url="http://127.0.0.1:1/v1"', "-c", 'model_providers.localtest.wire_api="responses"']
    env = {**os.environ, "CODEX_HOME":str(profile), "OTEL_SDK_DISABLED":"true"}
    proc = subprocess.Popen(args, cwd=profile, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                            text=True, stderr=subprocess.DEVNULL, start_new_session=True)
    seq = 0
    def request(method, params):
        nonlocal seq
        seq += 1
        proc.stdin.write(json.dumps({"id":seq, "method":method, "params":params})+"\n")
        proc.stdin.flush()
        for line in proc.stdout:
            response = json.loads(line)
            if response.get("id") == seq and "method" not in response:
                if "error" in response: raise RuntimeError("Codex declined " + method + ": " + str(response["error"]))
                return response["result"]
        raise RuntimeError("Codex closed during " + method)
    try:
        request("initialize", {"clientInfo":{"name":"imessage-receiver-test","version":"1"},"capabilities":{"experimentalApi":True}})
        proc.stdin.write('{"method":"initialized"}\n'); proc.stdin.flush()
        def thread():
            return request("thread/start", {"cwd":str(profile), "ephemeral":True})["thread"]["id"]
        first, second = thread(), thread()
        def call(name, args, session=first, server="messages"):
            return request("mcpServer/tool/call", {"threadId":session, "server":server, "tool":name,"arguments":args})
        def value(result):
            assert not result.get("isError"), "The MCP client declined the expected tool call."
            return json.loads(result["content"][0]["text"])
        paired = value(call("imessage_pair", {"code":code}))
        session = {"grant":paired["grant"]}
        discovery = call("list_event_types", {"server":"messages"}, server="events")
        assert "imessage.received" in discovery["content"][0]["text"], discovery
        watch = call("watch_event", {"server":"messages", "event":"imessage.received",
                     "arguments":{"watch":paired["watch"]}}, server="events")
        assert not watch.get("isError") and "Watching" in watch["content"][0]["text"]
        time.sleep(1)

        assert call("imessage_receive", session, second).get("isError")
        assert value(call("imessage_receive", session))["message"] is None
        with sqlite3.connect(db) as conn:
            row = conn.execute("INSERT INTO message VALUES(?,?,NULL,?,0,0,'iMessage',1,NULL)",
                (str(uuid4()), "Show my " + app + ".", int((time.time()-978307200)*1e9)))
            conn.execute("INSERT INTO chat_message_join VALUES(1,?)", (row.lastrowid,))
        for _ in range(35):
            incoming = value(call("imessage_receive", session))
            if incoming["message"]: break
            time.sleep(.2)
        assert incoming.get("text") == "Show my " + app + "."
        for _ in range(30):
            watches = call("list_watches", {}, server="events")
            rows, _ = json.JSONDecoder().raw_decode(watches["content"][0]["text"].lstrip())
            if rows and rows[0]["events"] > 0: break
            time.sleep(.5)
        assert rows[0]["events"] == 1, "Existing Events plugin did not collect the new occurrence"
        recent = call("recent_events", {"limit":1}, server="events")["content"][0]["text"]
        event_id = re.search(r"\[event ([^,]+),", recent).group(1)
        record = call("get_event", {"id":event_id}, server="events")["content"][0]["text"]
        assert json.loads(record.split("\n\n", 1)[1])["data"] == {"message":incoming["message"]}
        print("PASS repository Events adapter discovered and polled the iMessage occurrence in its owning Codex thread.", flush=True)
        turn = {**session, "message":incoming["message"]}
        inputs = {**turn, "arguments":tool_args or {}}
        assert call("app_" + tool, inputs, second).get("isError")
        original = call("app_" + tool, inputs)
        assert not original.get("isError") and call("app_" + tool, inputs) == original
        assert call("imessage_reply", {**turn, "text":caption}, second).get("isError")
        for _ in range(2):
            assert value(call("imessage_reply", {**turn, "text":caption}))["status"] == "submitted"
        assert call("app_" + tool, inputs).get("isError")
        print("PASS real Codex app-server tool round trip, cross-thread denial, retry and closed-turn checks.", flush=True)
    finally:
        proc.stdin.close()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            os.killpg(proc.pid, signal.SIGTERM)
            proc.wait(timeout=8)
