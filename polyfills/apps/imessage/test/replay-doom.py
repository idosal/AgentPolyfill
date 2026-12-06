"""Open a previously captured Arcade result in the two-participant Messages simulator."""
import argparse
from http.server import BaseHTTPRequestHandler, HTTPServer
import secrets
import threading
import json
import os
from pathlib import Path
import subprocess
import tempfile
import shutil
import time
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

from channel_fixture import prepare_channel

from receiver import agent_request, verify
from simulator_keys import keyboard

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--archive", type=Path, required=True, help="Private completed Codex DOOM agent-simulator run")
parser.add_argument("--view", type=Path, required=True, help="Original pinned game-viewer resource HTML")
parser.add_argument("--udid", required=True)
parser.add_argument("--probe-doom-renderer", action="store_true", help="Verify the original cover and bubble preview independently of keyboard gameplay")
parser.add_argument("--crash-before-reply", action="store_true", help="Kill the broker after the Claude Channels tool completes and before its final reply")
parser.add_argument("--restart-service", action="store_true", help="Restart after receiving the bubble and before tapping it")
parser.add_argument("--standalone-keyboard", action="store_true", help="compare the same launch in a standalone WKWebView")
parser.add_argument("--module-cache", type=Path)
keyboard_mode = parser.add_mutually_exclusive_group()
keyboard_mode.add_argument("--hardware-keyboard", action="store_true", help="use real Mac down/up events targeted to the frontmost receiver simulator")
keyboard_mode.add_argument("--simulator-hid", type=Path, help="AXe executable for HID events directed only to the selected receiver simulator")
parser.add_argument("--observe-keyboard", action="store_true", help="install the test-only WebKit responder probe for a physical keyboard diagnostic")
parser.add_argument("--verify-keyboard-focus", action="store_true", help="also test a canvas and a text editor in separate sandbox frames")
parser.add_argument("--work-parent", type=Path)
args = parser.parse_args()
root = Path(__file__).resolve().parents[1]
archive = args.archive.resolve()
work = Path(tempfile.mkdtemp(prefix="imsg-hangar-", dir=args.work_parent)).resolve()
print("Receiver evidence: " + str(work), flush=True)

previous = json.loads((archive / "service.json").read_text())
chat = "iMessage;-;+18885551212"  # Apple's built-in simulated agent.
assert previous["chatId"] == chat and previous["serverName"] == "doom"
config = {
    "socket": str(work / "agent.sock"), "serverName": "doom", "chatId": chat,
    "sendblue": previous["sendblue"], "approvedDomains": previous["approvedDomains"],
    "mcpServers": {"doom": {"url": "http://127.0.0.1:1/no-upstream"}},
}
if args.restart_service or args.crash_before_reply:
    config["resultRetention"] = {"hours": 1, "keyEnv": "TEST_RESULT_KEY"}
(work / "service.json").write_text(json.dumps(config))
events = [json.loads(line) for line in (archive / "codex-events.jsonl").read_text().splitlines()]
original, = [e["item"] for e in events if e["type"] == "item.completed" and e["item"].get("tool") == "app_get_game_by_id"]
saved_card = json.loads((archive / "provider.jsonl").read_text())["app_card"]


env = {**os.environ, "REPLAY_ARCHIVE": str(archive), "REPLAY_VIEW": str(args.view.resolve()),
       "TEST_RESULT_KEY": secrets.token_hex(32), "MCP_BUBBLE_CAPTURE": str(work / "provider.jsonl"), "SENDBLUE_API_KEY_ID": "fixture-id",
       "SENDBLUE_API_SECRET_KEY": "fixture-secret"}
# The preload supplies the saved result in place of the MCP connection and intercepts every provider request.
cmd = ["node", "--experimental-test-module-mocks", "--import", str(root / "test/replay-doom.mjs"),
       "agent-service.mjs", str(work / "service.json")]
with (work / "server.log").open("w") as log:
    proc = subprocess.Popen(cmd, cwd=root, env=env, stdout=subprocess.PIPE, stderr=log, text=True)
    try:
        pair = next((line.strip() for line in proc.stdout if line.startswith("http://127.0.0.1:")), None)
        if not pair:
            raise RuntimeError(f"Saved result could not be loaded. See {work / 'server.log'}")
        def restart(hard):
            global proc
            proc.kill() if hard else proc.terminate()
            proc.wait(timeout=10)
            proc = subprocess.Popen(cmd, cwd=root, env={**env, "REPLAY_NO_UPSTREAM": str(work / "unexpected-upstream")},
                                    stdout=subprocess.PIPE, stderr=log, text=True)
            restored = next((line.strip() for line in proc.stdout if line.startswith("http://")), None)
            if restored != pair:
                raise RuntimeError("Broker did not restore the existing pairing")

        if args.crash_before_reply:
            channel, db = prepare_channel(root, work, archive / "official/server.ts", shutil.which("bun"),
                                          config["socket"], chat, chat.split(";")[-1])
            with subprocess.Popen(["node", "test/claude-channel.mjs", str(channel), str(db), "crash-before-reply"],
                                  cwd=root, env={**env, "MCP_TEST_BARRIER":str(work), "MCP_TEST_APP":"doom",
                                  "MCP_TEST_TOOL":"get_game_by_id", "MCP_TEST_TOOL_ARGS":json.dumps(original["arguments"]["arguments"]),
                                  "MCP_TEST_CAPTION":saved_card["layout"]["caption"]}, stdout=log, stderr=log) as client:
                try:
                    deadline = time.monotonic() + 15
                    while not (work / "tool-completed").exists():
                        if client.poll() is not None or time.monotonic() > deadline:
                            raise RuntimeError("Channel tool did not complete")
                        time.sleep(0.05)
                    address = urlsplit(pair)
                    request = Request("http://" + address.netloc + "/inbox", headers={"Authorization":"Bearer "+address.fragment})
                    with urlopen(request, timeout=3) as response:
                        original_item, = json.load(response)["items"]
                    assert not (work / "provider.jsonl").exists()
                    restart(hard=True)
                    (work / "broker-restored").touch()
                    assert client.wait(timeout=20) == 0, "Native adapter recovery failed"
                finally:
                    if client.poll() is None: client.terminate()
            cards = (work / "provider.jsonl").read_text().splitlines()
            assert len(cards) == 1 and json.loads(cards[0])["app_card"]["url"].endswith("/" + original_item["id"])
            assert not (work / "outgoing").exists() and not (work / "unexpected-upstream").exists()
            print("PASS surviving Claude Channels adapter submitted its final answer twice, produced one original card after SIGKILL.", flush=True)
        else:
            tool, = agent_request(config["socket"], "/catalog", {})["tools"]
            replay = agent_request(config["socket"], "/invoke", {"chatId": chat, "descriptor": tool, "tool": tool["name"],
                                      "args": original["arguments"]["arguments"], "callId": "archive", "turn": "archive"})
            assert replay["result"]["content"] == original["result"]["content"]
            response = agent_request(config["socket"], "/reply", {"chatId": chat, "text": saved_card["layout"]["caption"], "turn": "archive"})
            assert response["status"] == "submitted"
        card = json.loads((work / "provider.jsonl").read_text())["app_card"]
        assert card["layout"] == saved_card["layout"] and card["interactive"] is True
        reply = {**card["layout"], "url": card["url"], "layout": "live"}
        case = "doom-probe" if args.probe_doom_renderer else "doom"
        barrier = None
        barrier_url = None
        restarted = threading.Event()
        if args.restart_service:
            token = "/" + secrets.token_urlsafe(24)

            class Restart(BaseHTTPRequestHandler):
                def log_message(self, *args):
                    pass

                def do_GET(self):
                    global proc
                    if self.path != token or restarted.is_set():
                        return self.send_error(404)
                    restart(hard=False)
                    restarted.set()
                    self.send_response(200)
                    self.end_headers()

            barrier = HTTPServer(("127.0.0.1", 0), Restart)
            barrier_url = "http://127.0.0.1:" + str(barrier.server_port) + token
            threading.Thread(target=barrier.serve_forever, daemon=True).start()
        if args.verify_keyboard_focus:
            if not args.hardware_keyboard and not args.simulator_hid:
                parser.error("--verify-keyboard-focus requires a keyboard driver")
            os.environ["MCP_TEST_KEYBOARD_FOCUS"] = "1"
        if args.standalone_keyboard:
            address = urlsplit(pair)
            item = urlsplit(card["url"]).path.rsplit("/", 1)[1]
            request = Request("http://" + address.netloc + "/v/" + item + "/open", headers={"Authorization":"Bearer " + address.fragment})
            with urlopen(request,timeout=5) as response:
                os.environ["MCP_STANDALONE_VIEW"] = json.load(response)["url"]
        with keyboard(work, args.hardware_keyboard, simulator_hid=args.simulator_hid, udid=args.udid) as keys, verify(root, work, args.udid, pair, [reply], case=case, record=True, before_tap_url=barrier_url, keyboard_url=keys,
                    observe_focus=args.observe_keyboard and args.hardware_keyboard,
                    module_cache=args.module_cache, configuration="Release"):
            if barrier:
                assert restarted.is_set() and not (work / "unexpected-upstream").exists()
                assert len((work / "provider.jsonl").read_text().splitlines()) == 1
                print("PASS same received reply tapped after broker restart, original pairing, one submission", flush=True)
            print("PASS Release receiver", flush=True)
    finally:
        proc.terminate()
        proc.wait(timeout=15)
