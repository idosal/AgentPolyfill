"""SIGKILL the real broker after the official channel admits a synthetic message, before pickup."""
import argparse
import json
import os
from pathlib import Path
import shutil
import sqlite3
import subprocess
import tempfile
import time
from uuid import uuid4
from channel_fixture import prepare_channel
from receiver import agent_request


def exercise(official, parent):
    root = Path(__file__).resolve().parents[1]
    work = Path(tempfile.mkdtemp(prefix="portable-restart-", dir=parent))
    socket = str(work / "agent.sock")
    chat = "iMessage;-;+18885551212"
    ch, incoming = prepare_channel(root, work, official, shutil.which("bun"), socket, chat, chat.split(";")[-1])
    trace = work / "trace"
    config = {"socket":socket, "chatId":chat, "serverName":"fixture",
              "mcpServers":{"fixture":{"command":shutil.which("node"),"args":[str(root/"test/agent-fixture.mjs"),str(trace)]}},
              "portableChannel":{"host":"codex","channel":json.loads(ch.read_text())["channel"]},
              "sendblue":{"fromNumber":"+12025550102","teamId":"ABCDE12345","bundleId":"org.agentpolyfill.test"}}
    settings = work / "service.json"
    settings.write_text(json.dumps(config))
    env = {**os.environ,"MCP_BUBBLE_CAPTURE":str(work/"out.jsonl"),"SENDBLUE_API_KEY_ID":"fixture-id","SENDBLUE_API_SECRET_KEY":"fixture-secret"}
    def start():
        return subprocess.Popen(["node","--import",str(root/"test/capture-bubble.mjs"),str(root/"agent-service.mjs"),str(settings)],
                                env=env,stdout=subprocess.PIPE,stderr=log,text=True)
    def route(action, data):
        return agent_request(socket,"/portable/"+action, data)
    def emit():
        with sqlite3.connect(incoming) as conn:
            m = conn.execute("INSERT INTO message VALUES(?,?,NULL,?,0,0,'iMessage',1,NULL)",
                             (guid, body, int((time.time()-978307200)*1e9)))
            conn.execute("INSERT INTO chat_message_join VALUES(1,?)",(m.lastrowid,))
    with (work/"broker.log").open("w") as log:
        proc = start()
        try:
            assert proc.stdout.readline().strip() == "Messages gateway ready."
            code = proc.stdout.readline().strip().split()[-1]
            scope = {"host":"codex","scope":str(uuid4())}
            paired = route("pair",{**scope,"code":code})
            actor = {**scope,"grant":paired["grant"]}
            cursor = route("poll",{"watch":paired["watch"]})["cursor"]
            body, guid = "Private synthetic unread payload " + uuid4().hex, str(uuid4())
            emit()
            db = work/"invocations.sqlite"
            with sqlite3.connect(db) as conn:
                deadline = time.monotonic()+10
                while conn.execute("SELECT COUNT(*) FROM portable_pending").fetchone()[0]!=1:
                    if time.monotonic()>deadline: raise RuntimeError("No pending admission")
                    time.sleep(.05)
            proc.kill()
            proc.wait(5)
            assert all(x.encode() not in db.read_bytes() for x in (body, paired["grant"],paired["watch"]))
            proc=start()
            assert proc.stdout.readline().strip() == "Messages gateway ready."
            try: route("receive",{**actor,"scope":str(uuid4())})
            except (RuntimeError,AssertionError): pass
            else: raise AssertionError("Other session read the message")
            emit()
            time.sleep(1.5)
            events=route("poll",{"watch":paired["watch"],"cursor":cursor})["events"]
            assert len(events)==1
            message=events[0]["data"]["message"]
            pending=route("receive",{**actor,"message":message})
            assert pending["text"]==body
            tool=next(t for t in route("catalog",{})["tools"] if t["name"]=="create")
            owner={**actor,"message":message}
            route("invoke",{**owner,"tool":"create","args":{},"descriptor":tool})
            for _ in range(2):
                assert route("reply",{**owner,"text":"The original result is ready."})["status"]=="submitted"
            assert route("receive",actor)=={"message":None}
            assert len((work/"out.jsonl").read_text().splitlines())==1
            assert sum(json.loads(l)["method"]=="tools/call" for l in trace.read_text().splitlines())==1
            print("PASS unread SIGKILL recovery, original scope and cursor, duplicate inbound and reply suppressed, one tool call and one app card.")
        finally:
            proc.terminate()
            proc.wait(10)


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--channel",required=True,type=Path)
    p.add_argument("--work-parent",default="/private/tmp")
    args=p.parse_args()
    exercise(args.channel,args.work_parent)
