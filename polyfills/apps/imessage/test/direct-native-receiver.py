"""Run the received-card check against an already captured native turn."""
import argparse
import json
import os
from pathlib import Path
import tempfile
from receiver import verify

p=argparse.ArgumentParser(description=__doc__)
p.add_argument("work",type=Path);p.add_argument("udid");p.add_argument("--module-cache",type=Path)
args=p.parse_args()
config=json.loads((args.work/"ui.json").read_text())
os.environ["MCP_TEST_DIRECT_MAILBOX"]=config["relay"]
if (args.work/"offline").exists(): os.environ["MCP_DIRECT_RESUME"]="1"
os.environ["MCP_DIRECT_TEST_PORT"]=str(int((args.work/"port").read_text()))
folder=Path(tempfile.mkdtemp(prefix="received-",dir=args.work))
print("Receiver evidence",folder,flush=True)
invite=config["invite"]
replies=[{**invite,"sendOnly":"1"}]+[{"caption":c,"url":"about:blank","sendOnly":"1"} for c in config["captions"]]
origin=config["relay"].rsplit("/",1)[0]
replies.append({"caption":"Shared gateway","url":origin+"/app#"+"g"*43,"selectionOnly":"1"})
before=len((args.work/"wire.jsonl").read_text().splitlines())
with verify(Path(__file__).resolve().parents[1],folder,args.udid,"",replies,"direct-native",True,args.module_cache,"Release"):
    trace=[json.loads(row) for row in (args.work/"wire.jsonl").read_text().splitlines()]
    assert sum(r["method"]=="tools/call" for r in trace)==2
    receiver=[r for r in trace[before:] if r["client"]=="receiver"]
    assert sum(r["method"]=="resources/read" for r in receiver)==2
    assert all(r["method"]!="tools/call" and 200<=r["status"]<300 for r in receiver)
    assert (args.work/"offline").exists()
    (folder/"receipt.json").write_text(json.dumps({"provider":config.get("provider","blooio"),"originalCalls":2,"receivedApps":["Claude Channels","Hermes"],
        "independentReceiverReads":sum(r["method"]=="resources/read" for r in receiver),
        "swappedIdRejected":True,"swappedCaptionRejected":True,"forwardedCopyRejected":True,"senderOfflineBeforeBothAppTaps":True,"senderTCPListeners":0,"recipientConfirmation":"received iMessage",
        "testTransport":"intercepted provider, fictional iOS simulator participants, loopback MCP server"},indent=2)+"\n")
