"""Use the signed-in Codex app server, two new terminal sessions and a simulator-only inbox."""
import json
import os
from pathlib import Path
import shutil
import sqlite3
import sys
import time
from uuid import uuid4

from codex_idle import run_idle


def exercise(binary, root, work, socket, code, db, caption, host='codex'):
    profile = work / "codex-model"
    project = work / "project"
    for path in (profile, project):
        path.mkdir(mode=0o700)
    remote = "unix://" + str(work / "codex.sock")
    names = ["imessage_pair", "imessage_receive", "app_get-budget-data", "imessage_reply"]
    node = shutil.which("node")
    route = work / "local-test-route.json"
    route.write_text(json.dumps({"idle":True,"db":str(db),"caption":caption,"code":code,
                                 "command":[node,str(root/"host-channel.mjs"),socket,host]}))
    route.chmod(0o600)
    messages = {"command":sys.executable,"args":[str(root/"test/signed_channel_turn.py"),str(work)],
                "tools":{name:{"approval_mode":"approve"} for name in names}}
    events = {"command":node,"args":[str(root.parents[1]/"events/codex/plugin/dist/helper.js")],
              "env":{"CODEX_HOME":str(profile),"MCP_EVENTS_SERVERS":"messages","MCP_EVENTS_CODEX_REMOTE":remote,
                     "MCP_EVENTS_CONFIG":str(profile/"servers.json")},
              "tools":{"watch_event":{"approval_mode":"approve"}}}
    if host == "t3-codex":
        events["args"] = [str(root.parents[1]/"events/t3/plugin/dist/server.js")]
        events["env"].pop("MCP_EVENTS_CODEX_REMOTE")
        events["env"].update(T3CODE_HOME=str(work/"t3"), MCP_EVENTS_T3_BIN=binary)
        events["env_vars"] = ["T3CODE_THREAD_ID"]
        messages["env_vars"] = ["T3CODE_THREAD_ID"]
    (profile/"servers.json").write_text(json.dumps({"mcpServers":{"messages":messages}}))
    def toml(value):
        if isinstance(value,dict):
            return "{"+",".join(json.dumps(k)+"="+toml(v) for k,v in value.items())+"}"
        return json.dumps(value)
    account = Path(os.environ.get("CODEX_HOME", Path.home()/".codex"))
    args = []
    def setting(key, value):
        args.extend(["-c", key+"="+toml(value)])
    setting("mcp_servers",{"messages":messages,"events":events})
    setting("plugins",{})
    setting("projects",{str(project):{"trust_level":"trusted"}})
    setting("sandbox_mode","read-only")
    setting("features.apps",False)
    setting("model","gpt-6.2-sol")
    setting("model_provider","openai")
    setting("model_reasoning_effort","low")
    server_env = {k:os.environ[k] for k in ("HOME","PATH","SHELL","TMPDIR","LANG") if k in os.environ}
    server_env.update(CODEX_HOME=str(account),CODEX_SQLITE_HOME=str(account),OTEL_SDK_DISABLED="true")
    client_env = {**server_env,"CODEX_HOME":str(profile),"CODEX_SQLITE_HOME":str(profile)}
    prompt = ("Use only the messages and events MCP servers. Pair this simulator conversation with "
              "imessage_pair code fixture-code. Call watch_event on server messages, event imessage.received "
              "with arguments containing the returned watch. Finish your turn once the watch is registered. "
              "On a later [mcp-events] notification use imessage_receive, call the requested app once and "
              "submit the requested caption using imessage_reply. Do not poll during setup or use shell tools.")
    def inject():
        with sqlite3.connect(db) as conn:
            row = conn.execute("INSERT INTO message VALUES(?,?,NULL,?,0,0,'iMessage',1,NULL)",
                               (str(uuid4()),"Show my budget. Use Budget Allocator once and reply exactly: "+caption,
                                int((time.time()-978307200)*1e9)))
            conn.execute("INSERT INTO chat_message_join VALUES(1,?)",(row.lastrowid,))
    try:
        with (work/"model-host.log").open("w") as log:
            if host == "t3-codex":
                from t3_idle import run_t3
                run_t3(binary,work,project,server_env,args,log,prompt,inject,caption)
            else:
                run_idle(binary,client_env,project,remote,(work/"private-watch").is_file,inject,
                         (work/"provider.jsonl").is_file,log,server_env=server_env,overrides=args,owner_prompt=prompt)
        calls=[json.loads(line) for line in (work/"host-tool-names.jsonl").read_text().splitlines()]
        assert calls.count(names[0])==calls.count(names[2])==calls.count(names[3])==1 and names[1] in calls
        print("PASS signed-in Codex existing-thread wake and single original Budget reply.",flush=True)
    finally:
        route.unlink(missing_ok=True)
        (work/"private-watch").unlink(missing_ok=True)
