"""Relay only a confirmation read from a fictional peer's received Messages cell."""
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import os
import subprocess
import json
import re
import secrets
import sqlite3
import threading
import time
from urllib.parse import urlsplit
from urllib.request import Request, urlopen
from uuid import uuid4


@contextmanager
def enrollment_relay(work, db, channel):
    route = "/" + secrets.token_urlsafe(24)
    seen = []
    class Relay(BaseHTTPRequestHandler):
        def log_message(self, *args): pass

        def do_POST(self):
            if self.path != route or int(self.headers.get("Content-Length", 0)) > 512:
                self.send_error(400)
                return
            data = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            peer, text = data["participant"], data["text"]
            if peer not in ["+18885551212", "+15555648583"] or not re.fullmatch(r"Connect MCP Apps [A-Za-z0-9_-]{22}", text):
                self.send_error(400)
                return
            chat = "iMessage;-;" + peer
            if channel == "hermes":
                endpoint = (work/"confirmation-adapter").read_text()
                target = urlsplit(endpoint)
                if target.scheme != "http" or target.hostname not in {"127.0.0.1", "localhost"} or not target.port:
                    self.send_error(400, "Expected a simulator-local webhook")
                    return
                payload = {"type":"new-message","data":{"guid":str(uuid4()),"text":text,"handle":{"address":peer},
                           "isFromMe":False,"chats":[{"guid":chat}]}}
                with urlopen(Request(endpoint,json.dumps(payload).encode(),{"Content-Type":"application/json"}), timeout=8) as resp:
                    assert resp.status == 200
            else:
                with sqlite3.connect(db) as conn:
                    row = conn.execute("SELECT rowid FROM chat WHERE guid=?", (chat,)).fetchone()
                    if row:
                        chat_row, = row
                        handle, = conn.execute("SELECT handle_id FROM chat_handle_join WHERE chat_id=?", (chat_row,)).fetchone()
                    else:
                        handle = conn.execute("INSERT INTO handle VALUES(?)",(peer,)).lastrowid
                        chat_row = conn.execute("INSERT INTO chat VALUES(?,?,45)",(chat,"other fixture DM")).lastrowid
                        conn.execute("INSERT INTO chat_handle_join VALUES(?,?)",(chat_row,handle))
                    message = conn.execute("INSERT INTO message VALUES(?,?,?,?,?,?,?,?,?)",
                        (str(uuid4()),text,None,int((time.time()-978307200)*1e9),0,0,"iMessage",handle,None)).lastrowid
                    conn.execute("INSERT INTO chat_message_join VALUES(?,?)",(chat_row,message))
            seen.append(peer)
            self.send_response(200)
            self.end_headers()
    server = ThreadingHTTPServer(("127.0.0.1",0),Relay)
    worker = threading.Thread(target=server.serve_forever,daemon=True)
    worker.start()
    try:
        yield f"http://127.0.0.1:{server.server_port}{route}"
        assert seen == ["+15555648583","+18885551212"], seen
    finally:
        server.shutdown()
        server.server_close()
        worker.join()


@contextmanager
def restored_adapter(root, work, archive, channel, hermes_python):
    ready = work / "confirmation-adapter"
    db = archive / "official/test.sqlite"
    env = {**os.environ, "MCP_TEST_CONFIRMATION_READY":str(ready), "MCP_TEST_CONFIRMATION_ONLY":"1",
           "MCP_TEST_NATIVE":"1", "MCP_TEST_PEER":"+18885551212", "HERMES_HOME":str(archive/"hermes"),
           "MCP_BUBBLE_CAPTURE":str(work/"unexpected-submission.jsonl")}
    command = (["node","test/claude-channel.mjs",str(archive/"claude.json"),str(db),"confirmation-only"]
               if channel == "claude" else [str(hermes_python),"test/hermes-channel.py"])
    with subprocess.Popen(command,env=env,cwd=root) as proc:
        try:
            for _ in range(600):
                if ready.exists(): break
                if proc.poll() is not None: raise RuntimeError("Confirmation listener stopped")
                time.sleep(0.1)
            else: raise TimeoutError("No native confirmation listener")
            with enrollment_relay(work, db, channel) as address:
                yield address
        finally:
            (work/"confirmation-adapter.done").touch()
            try:
                proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                proc.terminate()
                proc.wait(timeout=10)
            if proc.returncode: raise RuntimeError("The native confirmation listener failed")
