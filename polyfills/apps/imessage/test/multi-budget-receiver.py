"""Exercise unmodified Budget servers with identical tool names in one simulator DM."""
import argparse
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
import os
from pathlib import Path
import secrets
import shutil
import subprocess
import sys
import tempfile
import threading
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

from receiver import agent_request, owner_pairing_link, verify

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--budget", required=True, type=Path, help="Unmodified Budget Allocator server entry")
parser.add_argument("--udid", required=True)
parser.add_argument("--queued-preview", action="store_true", help="Receive a third reply while both snapshot workers are occupied")
parser.add_argument("--module-cache", type=Path)
parser.add_argument("--artifacts-parent", type=Path, help="volume for private test builds and raw footage")
args = parser.parse_args()
root = Path(__file__).resolve().parents[1]
work = Path(tempfile.mkdtemp(prefix="imsg-budget-", dir=args.artifacts_parent)).resolve()
print("Receiver evidence: " + str(work), flush=True)
names = ["planning", "forecast", "reserve"] if args.queued_preview else ["planning", "forecast"]
recipients = names[-1:] if args.queued_preview else names
socket_path = str(work / "agent.sock")
chat = "iMessage;-;+18885551212"  # Apple's built-in simulated agent
config = {"nativeDelivery":"gateway", "socket": socket_path, "chatId": chat, "serverNames": names,
          "sendblue": {"fromNumber": "+12025550102", "teamId": "ABCDE12345", "bundleId": "test.counter.extension"},
          "mcpServers": {n: {"command": sys.executable, "args": [str(root / "test/trace-server.py"),
                             str(work / (n + ".jsonl")), shutil.which("node"), str(args.budget.resolve()), "--stdio"]}
                         for n in names}}
(work / "service.json").write_text(json.dumps(config))
env = {**os.environ, "MCP_BUBBLE_CAPTURE": str(work / "cards.jsonl"), "TEST_THUMBNAIL_DIR": str(work),
       "SENDBLUE_API_KEY_ID": "fixture-id", "SENDBLUE_API_SECRET_KEY": "fixture-secret", "TEST_RENDER_ORIGINAL": "1"}
token = "/" + secrets.token_urlsafe(24)


class Release(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        if self.path != token or (work / "release").exists():
            return self.send_error(404)
        (work / "release").touch()
        self.send_response(200)
        self.end_headers()


with HTTPServer(("127.0.0.1", 0), Release) as barrier, (work / "broker.log").open("w") as log:
    threading.Thread(target=barrier.serve_forever, daemon=True).start()
    proc = subprocess.Popen(["node", "--experimental-test-module-mocks", "--import", "./test/deferred-thumbnail.mjs",
                             "agent-service.mjs", str(work / "service.json")], cwd=root, env=env,
                            stdout=subprocess.PIPE, stderr=log, text=True)
    try:
        pair = owner_pairing_link(proc,root,work/"service.json")
        parts = urlsplit(pair)
        headers = {"Authorization": "Bearer " + parts.fragment}

        def read(path):
            return json.load(urlopen(Request(parts.scheme + "://" + parts.netloc + path, headers=headers), timeout=8))

        catalog = agent_request(socket_path, "/catalog", {})["tools"]
        ids = {}
        for name in names:
            descriptor, = [d for d in catalog if d["name"] == name + "__get-budget-data"]
            result = agent_request(socket_path, "/invoke", {"chatId": chat, "turn": name, "callId": name,
                                   "tool": descriptor["name"], "descriptor": descriptor, "args": {}})
            ids[name] = result["invocation"]["id"]
            if name not in recipients:
                continue
            assert agent_request(socket_path, "/reply", {"chatId": chat, "turn": name,
                                 "text": name.capitalize() + " budget."})["status"] == "submitted"
        assert len(set(ids.values())) == len(names) == len(read("/inbox")["items"])
        assert not (work / "release").exists()
        assert all("image" not in read("/v/" + i + "/preview") for i in ids.values())
        def render_events():
            return [json.loads(line) for line in (work / "renders.jsonl").read_text().splitlines()]
        assert render_events() == [{"event":"start", "source":name} for name in names[:2]]
        cards = [json.loads(line)["app_card"] for line in (work / "cards.jsonl").read_text().splitlines()]
        assert [c["url"].split("/")[-1] for c in cards] == [ids[name] for name in recipients]
        with verify(root, work, args.udid, pair, [{**c["layout"], "url": c["url"], "layout": "live"} for c in cards],
                    case="budget", app_snapshot=True, record=True, configuration="Release", module_cache=args.module_cache,
                    release_snapshot_url="http://127.0.0.1:" + str(barrier.server_port) + token):
            for name in recipients:
                assert read("/v/" + ids[name] + "/preview")["mirrored"]
            for name in names:
                trace = [json.loads(l) for l in (work / (name + ".jsonl")).read_text().splitlines()]
                assert [r["name"] for r in trace if r["method"] == "tools/call"] == ["get-budget-data"]
            running = set()
            events = render_events()
            assert [row["source"] for row in events if row["event"] == "start"] == names
            for row in events:
                if row["event"] == "start":
                    running.add(row["source"])
                    assert len(running) <= 2
                else:
                    running.remove(row["source"])
            assert not running
            if args.queued_preview:
                print("PASS third Budget reply received with both workers busy, chart appeared, slider moved, bubble updated.", flush=True)
            else:
                print("PASS two received replies, one pairing, snapshot after receipt, two sliders, one call per server.", flush=True)
    finally:
        barrier.shutdown()
        proc.terminate()
        proc.wait(timeout=15)
