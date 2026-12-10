"""Exercise the Apple receiver using the exact previously submitted synthetic Budget reply."""
from contextlib import ExitStack
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
from urllib.parse import urlsplit

from receiver import owner_pairing_link, verify

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("archive", type=Path, help="private Budget simulator evidence directory")
parser.add_argument("udid")
parser.add_argument("--module-cache", type=Path)
group = parser.add_mutually_exclusive_group()
parser.add_argument("--hermes-python", type=Path)
group.add_argument("--connect-channel",choices=["claude","hermes"])
group.add_argument("--unpaired", action="store_true",
                    help="verify that a recipient without pairing cannot open the captured result")
args = parser.parse_args()
root = Path(__file__).resolve().parents[1]
archive = args.archive.resolve()
config = json.loads((archive/"service.json").read_text())
if not (config["chatId"] == "iMessage;-;+18885551212" and config["serverName"] == "budget"
        and config["sendblue"]["fromNumber"] == "+12025550102" and "endpoints" not in config
        and Path(config["socket"]) == archive/"agent.sock"):
    parser.error("Select a local Budget simulator run.")
if not args.unpaired and config.get("resultRetention", {}).get("keyEnv") != "MCP_TEST_RETENTION_KEY":
    parser.error("Opening the original requires a run with encrypted result retention.")

wire = (archive/"wire.jsonl").read_bytes()
provider = (archive/"provider.jsonl").read_bytes()
operations = [json.loads(line)["method"] for line in wire.splitlines()]
if operations[:3] != ["initialize", "resources/read", "tools/call"] or any(op != "initialize" for op in operations[3:]):
    parser.error("A single captured original is required.")
body, = [json.loads(line) for line in provider.splitlines()]
card = body["app_card"]
if not card["interactive"] or card["extensionBundleId"] != "org.agentpolyfill.MCPApps.MessagesExtension":
    parser.error("The captured card must target the simulator extension.")
reply = {"caption":card["layout"]["caption"], "subcaption":card["layout"]["subcaption"],
         "url":card["url"], "layout":"live"}

work = Path(tempfile.mkdtemp(prefix="receiver-retry-", dir=archive))
print("Receiver evidence", work, flush=True)
def assert_archive_unchanged():
    after = (archive/"wire.jsonl").read_bytes()
    allowed = args.connect_channel and after.startswith(wire) and all(json.loads(row)["method"] == "initialize" for row in after[len(wire):].splitlines())
    if ((after != wire and not allowed)
            or (archive/"provider.jsonl").read_bytes() != provider
            or (work/"unexpected-submission.jsonl").exists()):
        raise RuntimeError("The receiver retry issued another upstream call or provider submission.")


if args.unpaired:
    try:
        with verify(root, work, args.udid, "", [reply], case="unpaired", record=True,
                    module_cache=args.module_cache, configuration="Release"):
            pass
    finally:
        assert_archive_unchanged()
    print("PASS received the original unpaired card, withheld the private preview and required pairing after tap.", flush=True)
    raise SystemExit(0)


env = {**os.environ, "MCP_TEST_RETENTION_KEY":(archive/"recovery.key").read_text(),
       "MCP_BUBBLE_CAPTURE":str(work/"unexpected-submission.jsonl"),
       "SENDBLUE_API_KEY_ID":"fixture-id", "SENDBLUE_API_SECRET_KEY":"fixture-secret"}
command = ["node", "--import", str(root/"test/capture-bubble.mjs"), "agent-service.mjs", str(archive/"service.json")]
with subprocess.Popen(command, env=env, cwd=root, stdout=subprocess.PIPE, text=True) as service:
    try:
        pair = owner_pairing_link(service,root,archive/"service.json")
        address = urlsplit(pair)
        board = hashlib.sha256(address.fragment.encode()).hexdigest()[:32]
        if address.hostname != "127.0.0.1" or address.path != "/pair" or not address.fragment:
            raise RuntimeError("Local broker did not restore its pairing.")
        if not urlsplit(reply["url"]).path.startswith("/result/" + board + "/"):
            raise RuntimeError("Pairing does not own the captured reply.")
        with ExitStack() as stack:
            if args.connect_channel:
                from enrollment_relay import restored_adapter
                if urlsplit(reply["url"]).netloc != address.netloc or "portableChannel" in config:
                    parser.error("The captured direct-channel reply must refer to the restored gateway.")
                os.environ["MCP_TEST_ENROLLMENT"] = stack.enter_context(restored_adapter(root,work,archive,args.connect_channel,args.hermes_python))
            stack.enter_context(verify(root, work, args.udid, pair, [reply], record=True, app_snapshot=True,
                                       module_cache=args.module_cache, configuration="Release"))
    finally:
        service.terminate()
        try:
            service.wait(timeout=6)
        except subprocess.TimeoutExpired:
            service.kill()
            service.wait()
        assert_archive_unchanged()
print("PASS same captured native reply, zero additional tool calls or provider submissions." if args.connect_channel
      else "PASS same captured native reply, zero additional upstream calls or provider submissions.", flush=True)
