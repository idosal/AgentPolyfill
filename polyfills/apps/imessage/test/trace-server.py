"""Relay an unchanged stdio server and record only the operations used as test evidence."""
import json
from pathlib import Path
import subprocess
import sys
from threading import Thread

trace = Path(sys.argv[1])
optional = sys.argv[2] == "--optional-preview-domain"
command = sys.argv[3:] if optional else sys.argv[2:]
server = subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE if optional else None)

def forward():
    try:
        for line in sys.stdin.buffer:
            message = json.loads(line)
            method = message.get("method")
            if method in {"initialize", "resources/read", "tools/call"}:
                record = {"pid": server.pid, "method": method, "name": message.get("params", {}).get("name")}
                with trace.open("a") as output:
                    print(json.dumps(record), file=output)
            server.stdin.write(line)
            server.stdin.flush()
    finally:
        server.stdin.close()

Thread(target=forward, daemon=True).start()
try:
    if optional:
        for line in server.stdout:
            message = json.loads(line)
            for content in message.get("result", {}).get("contents", []):
                if content.get("mimeType") == "text/html;profile=mcp-app":
                    ui = content.setdefault("_meta", {}).setdefault("ui", {})
                    ui.setdefault("csp", {}).setdefault("resourceDomains", []).append("https://preview-fixture.invalid")
            print(json.dumps(message), flush=True)
    server.wait()
finally:
    if server.poll() is None:
        server.terminate()
