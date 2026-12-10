"""Count actual WKWebView captures and uploads in the simulator test build only."""
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
import secrets
import os
import signal
import subprocess
from pathlib import Path
import threading
import time


@contextmanager
def preview_observer(work, udid):
    events = []
    token = "/" + secrets.token_urlsafe(24)
    def restart_extension():
        app = Path(subprocess.check_output(["xcrun","simctl","get_app_container",udid,"org.agentpolyfill.MCPApps","app"],text=True).strip())
        executable = app / "PlugIns/MessagesExtension.appex/MessagesExtension"
        if udid not in str(app) or not executable.is_file(): return False
        def running():
            rows = subprocess.check_output(["ps","-axo","pid=,comm="],text=True).splitlines()
            matches = set()
            for row in rows:
                parts = row.strip().split(None, 1)
                if len(parts) == 2 and parts[1] == str(executable):
                    matches.add(int(parts[0]))
            return matches
        pids = running()
        if not pids: return False
        for pid in pids:
            if pid in running():
                try:
                    os.kill(pid, signal.SIGTERM)
                except ProcessLookupError:
                    pass
        for _ in range(50):
            if not pids.intersection(running()): return True
            time.sleep(.1)
        return False

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def do_GET(self):
            prefix, _, event = self.path.rpartition("/")
            if prefix != token or event not in ("idle-start", "edit", "capture", "published", "visible", "restart-extension"):
                return self.send_error(404)
            if event == "restart-extension" and not restart_extension():
                return self.send_error(409)
            events.append((event, time.monotonic()))
            self.send_response(200)
            self.end_headers()

    with HTTPServer(("127.0.0.1", 0), Handler) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            yield "http://127.0.0.1:" + str(server.server_port) + token
        finally:
            server.shutdown()
            (work / "preview-events.json").write_text(json.dumps(events))
    start, = [t for k,t in events if k == "idle-start"]
    edit, = [t for k,t in events if k == "edit"]
    captures = sum(k == "capture" and start <= t < edit for k,t in events)
    delay = next(t for k,t in events if k == "published" and t > edit) - edit
    visible, = [t-edit for k,t in events if k=="visible"]
    assert captures <= 7 and delay < 5, (captures, delay)
    print(f"PASS {captures} idle captures in {edit-start:.1f}s; edit marker to new published frame {delay:.2f}s. Updated bubble visible after dismissing the view at {visible:.2f}s.", flush=True)
