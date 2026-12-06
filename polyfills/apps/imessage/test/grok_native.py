"""Keep the normal Grok shell bridge open while the private QA Bot runs its own commands."""
import json
import shutil
import subprocess
import sys
import time


def exercise(root, work, socket, code, db, caption):
    node = shutil.which("node")
    bridge = str(root / "grok-session.mjs")
    control = str(work / "grok-control.sock")
    route = work / "local-test-route.json"
    route.write_text(json.dumps({"db":str(db),"caption":caption,"code":code,
        "command":[node,str(root/"host-channel.mjs"),socket,"grok-bot"]}))
    relay = str(root/"test/signed_channel_turn.py")
    command = work / "messages-tool"
    command.write_text("#!"+sys.executable+"\n"
        "import json,subprocess,sys\n"
        "name=sys.argv[1]; args=json.loads(sys.argv[2])\n"
        "result=subprocess.run("+repr([node,bridge,"call",control])+",input=json.dumps({'name':name,'arguments':args}),text=True,capture_output=True)\n"
        "sys.stdout.write(result.stdout);sys.exit(result.returncode)\n")
    command.chmod(0o700)
    with (work/"grok-bridge.log").open("w") as log:
        proc = subprocess.Popen([node,bridge,"serve",control,sys.executable,relay,str(work)],
                                stdin=subprocess.PIPE,stdout=log,stderr=log)
        try:
            deadline=time.monotonic()+1200
            while time.monotonic()<deadline and proc.poll() is None:
                if (work/"provider.jsonl").exists():
                    calls=[json.loads(line) for line in (work/"host-tool-names.jsonl").read_text().splitlines()]
                    if calls.count("imessage_reply")==1:
                        assert calls.count("app_get-budget-data")==1 and "imessage_receive" in calls
                        print("PASS native Grok Bot local commands submitted one original Budget reply.",flush=True)
                        return
                time.sleep(.25)
            raise RuntimeError("No native Grok reply received through the local bridge")
        finally:
            proc.terminate()
            try: proc.wait(8)
            except subprocess.TimeoutExpired:
                proc.kill(); proc.wait()
            route.unlink(missing_ok=True)
            command.unlink(missing_ok=True)
