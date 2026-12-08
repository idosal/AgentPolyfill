"""Isolated native adapters and a loopback-only mailbox for Apple's simulator participants."""
import argparse
from contextlib import ExitStack
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import secrets
import sqlite3
import subprocess
import threading
import time
from uuid import uuid4
from channel_fixture import prepare_channel

p=argparse.ArgumentParser(description=__doc__)
for name in ("work","budget","channel","bun","hermes-python"):
    p.add_argument("--"+name,type=Path,required=True)
p.add_argument("--provider",choices=["blooio","sendblue"],default="blooio")
opts=p.parse_args()
root=Path(__file__).resolve().parents[1]
work=opts.work.resolve()
peer="+18885551212"
chat="iMessage;-;"+peer
capture=work/"provider.jsonl"
def card(body):
    if "imessage_app" in body: return body["imessage_app"]
    payload=body["app_card"]
    return {**payload["layout"],"url":payload["url"],"layout":"live" if payload["interactive"] else "template"}
def lines(path):
    return [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []
def until(predicate,seconds=40):
    end=time.monotonic()+seconds
    while not predicate():
        if time.monotonic()>end: raise TimeoutError("Timed out waiting for native adapter")
        time.sleep(.1)
def stop(process):
    if process.poll() is None:
        process.terminate()
        try: process.wait(timeout=8)
        except subprocess.TimeoutExpired: process.kill();process.wait()

with ExitStack() as stack:
    log=stack.enter_context((work/"adapters.log").open("a"))
    def start(command,env):
        proc=subprocess.Popen(command,cwd=root,env={**os.environ,**env},stdout=log,stderr=log)
        stack.callback(stop,proc)
        return proc
    trace=work/"wire.jsonl"
    upstream=start(["node","--import","./test/observe-server.mjs",str(opts.budget)],
        {"PORT":"0","DIRECT_PORT_FILE":str(work/"port"),"DIRECT_TRACE":str(trace)})
    until((work/"port").exists)
    socket=str(work/"agent.sock")
    adapter,db=prepare_channel(root,work,opts.channel,str(opts.bun),socket,chat,peer)
    home=work/"hermes"
    (home/"plugins").mkdir(parents=True)
    (home/"plugins/imessage-mcp-apps").symlink_to(root/"hermes",target_is_directory=True)
    (home/"config.yaml").write_text(json.dumps({"plugins":{"enabled":["imessage-mcp-apps"],"entries":{
        "imessage-mcp-apps":{"settings":{"socket":socket}}}},"tools":{"tool_search":{"enabled":"off"}}}))
    source="https://93.184.216.34/mcp"  # Both fixture transports route this identity to the local budget server.
    (work/"service.json").write_text(json.dumps({"socket":socket,"chatId":chat,"serverName":"budget",
        "mcpServers":{"budget":{"url":source,"direct":True}},opts.provider:{**({"channelId":"ch_fixture"} if opts.provider=="blooio" else {"fromNumber":"+12025550102"}),"teamId":"ABCDE12345",
        "bundleId":"org.agentpolyfill.MCPApps.MessagesExtension"}}))
    broker=start(["node","--import","./test/capture-bubble.mjs","agent-service.mjs",str(work/"service.json")],
        {"MCP_DIRECT_TEST_PORT":(work/"port").read_text(),"MCP_BUBBLE_CAPTURE":str(capture),"BLOOIO_API_KEY":"fixture-only","SENDBLUE_API_KEY_ID":"fixture-id","SENDBLUE_API_SECRET_KEY":"fixture-secret"})
    until(Path(socket).exists)
    # No sender network service may listen, including localhost.
    listeners=subprocess.run(["/usr/sbin/lsof","-a","-p",str(broker.pid),"-iTCP","-sTCP:LISTEN"],capture_output=True)
    assert listeners.returncode==1 and not listeners.stdout
    suffix=secrets.token_hex(3)
    captions=["Here’s your budget for project "+suffix+".","Here’s the allocation for plan "+suffix+"."]
    swapped_caption="Updated allocation "+suffix
    ready=work/"confirmation-adapter"
    env={"MCP_TEST_NATIVE":"1","MCP_TEST_PEER":peer,"MCP_BUBBLE_CAPTURE":str(capture),"MCP_TEST_CAPTION":captions[0],
         "MCP_TEST_CONFIRMATION_READY":str(ready)}
    claude=start(["node","test/claude-channel.mjs",str(adapter),str(db),"native"],env)
    until(lambda: ready.exists() or claude.poll() is not None)
    assert ready.exists(),(work/"adapters.log")
    invite,=lines(capture)
    assert "/i/" in card(invite)["url"]
    token="/"+secrets.token_urlsafe(24)
    lock=threading.Lock()
    def insert(text):
        with sqlite3.connect(db) as sql:
            mid=sql.execute("INSERT INTO message VALUES(?,?,?,?,?,?,?,?,?)",(str(uuid4()),text,None,int((time.time()-978307200)*1e9),0,0,"iMessage",1,None)).lastrowid
            sql.execute("INSERT INTO chat_message_join VALUES(1,?)",(mid,))
    class Mail(BaseHTTPRequestHandler):
        def log_message(self,*args): pass
        def do_POST(self):
            if self.path!=token or int(self.headers.get("Content-Length",0))>512:
                self.send_error(404);return
            value=json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            if value.get("participant")!=peer or not value["text"].startswith("Connect MCP Direct "):
                self.send_error(400);return
            with lock:
                if not (work/"offline").exists():
                    insert(value["text"])
                    until(lambda:len(lines(capture))==2)
                    (work/"confirmation-adapter.done").touch()
                    assert claude.wait(timeout=12)==0
                    hermes=start([str(opts.hermes_python),"test/hermes-channel.py"],{
                        **env,"HERMES_HOME":str(home),"MCP_TEST_CONFIRMATION_READY":"","MCP_TEST_CAPTION":captions[1]})
                    assert hermes.wait(timeout=70)==0
                    assert len(lines(capture))==3
                    stop(broker)
                    (work/"offline").touch()
            self.send_response(200);self.end_headers()
        def do_GET(self):
            if self.path=="/app":
                with (work/"gateway-loads").open("a") as visits: visits.write("load\n")
                self.send_response(200);self.send_header("Content-Type","text/html");self.end_headers()
                self.wfile.write(b"<p>Gateway page loaded</p>");return
            if self.path==token+"/visits":
                visits=work/"gateway-loads"
                count=len(visits.read_text().splitlines()) if visits.exists() else 0
                self.send_response(200);self.end_headers();self.wfile.write(str(count).encode());return
            if self.path not in [token+"/"+str(i) for i in range(1,5)] or not (work/"offline").exists():
                self.send_error(404);return
            index=int(self.path[-1])
            cards=[card(record) for record in lines(capture)]
            row=cards[index if index<=2 else 1].copy()
            if index==3:
                # Keep the first result and caption, with the second authentic result's ID.
                separator="&state=" if row["url"].startswith("data:") else "#"
                row["url"]=cards[2]["url"].split(separator)[0]+separator+row["url"].split(separator)[1]
            if index==4: row["caption"]=swapped_caption
            self.send_response(200);self.end_headers()
            self.wfile.write(json.dumps(row).encode())
    server=ThreadingHTTPServer(("127.0.0.1",0),Mail)
    stack.callback(server.server_close)
    (work/"ui.json").write_text(json.dumps({"relay":"http://127.0.0.1:"+str(server.server_port)+token,
        "provider":opts.provider,"invite":card(invite),"captions":[*captions,captions[0],swapped_caption]}))
    server.timeout=.5
    while not (work/"stop").exists(): server.handle_request()
