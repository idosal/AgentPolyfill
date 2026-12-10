"""Local XCTest fixture for down/up on a hardware keyboard attached to the receiver simulator."""
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
import json
import secrets
import subprocess
import threading


@contextmanager
def keyboard(work, enabled, *, simulator_hid=None, udid=None):
    if not enabled and not simulator_hid:
        yield None
        return
    binary = work / "simulator-key"
    if simulator_hid:
        inventory = json.loads(subprocess.check_output(["xcrun", "simctl", "list", "devices", "booted", "--json"]))
        if not any(device["udid"] == udid and device["name"].startswith("MCP Apps Receiver")
                   for runtime in inventory["devices"].values() for device in runtime):
            raise ValueError("Select the booted MCP Apps Receiver simulator")
    else:
        subprocess.run(["xcrun","swiftc",str(Path(__file__).with_name("SimulatorKey.swift")),"-o",str(binary)],check=True)
    path = "/" + secrets.token_urlsafe(24)
    keys = {"two":(19,0.13),"enter":(36,0.13),"escape":(53,0.13),"tab":(48,0.13),
            "up":(126,1.1),"right":(124,0.45)}
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass
        def do_GET(self):
            prefix, _, name = self.path.rpartition("/")
            if prefix != path or name not in keys:
                return self.send_error(404)
            if simulator_hid:
                usages = {"two":31, "enter":40, "escape":41, "tab":43, "up":82, "right":79}
                result = subprocess.run([str(simulator_hid), "key", str(usages[name]), "--duration",
                                         str(keys[name][1]), "--udid", udid], timeout=8)
                self.send_response(200 if result.returncode == 0 else 409)
                self.end_headers()
                return
            # System Events owns the Accessibility grant. Check the window and keyboard
            # there, then send only to Simulator's PID from the Swift helper.
            guard = '''tell application "System Events" to tell process "Simulator"
                if name of window 1 does not start with "MCP Apps Receiver" then error "Receiver is not selected"
                set frontmost to true
                delay 0.12
                if not frontmost or name of window 1 does not start with "MCP Apps Receiver" then error "Receiver is not frontmost"
                set itemRef to menu item "Connect Hardware Keyboard" of menu 1 of menu item "Keyboard" of menu 1 of menu bar item "I/O" of menu bar 1
                if value of attribute "AXMenuItemMarkChar" of itemRef is not "✓" then error "Hardware keyboard is disconnected"
            end tell'''
            code, hold = keys[name]
            if name in ("up","right"):
                result = subprocess.run(["osascript","-e",guard],timeout=5)
                if result.returncode == 0:
                    result = subprocess.run([str(binary),str(code),str(hold)],timeout=4)
            else:
                guard = guard.replace("end tell", f"key code {code}\nend tell")
                result = subprocess.run(["osascript","-e",guard],timeout=5)
            if result.returncode:
                print("Receiver keyboard guard failed for",name,"with exit",result.returncode,flush=True)
            self.send_response(200 if result.returncode == 0 else 409)
            self.end_headers()
    server = HTTPServer(("127.0.0.1",0),Handler)
    thread = threading.Thread(target=server.serve_forever,daemon=True)
    thread.start()
    try:
        yield "http://127.0.0.1:" + str(server.server_port) + path
    finally:
        server.shutdown()
        server.server_close()
