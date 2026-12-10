"""Run two Pi turns with a tool-capable Ollama model installed on this Mac."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys


def exercise(binary, root, work, socket, code, db, caption, model):
    profile = work / "pi"
    profile.mkdir(mode=0o700)
    node = shutil.which("node")
    route = work / "local-test-route.json"
    try:
        route.write_text(json.dumps({"idle":True,"db":str(db),"caption":caption,"code":code,
            "command":[node,str(root/"host-channel.mjs"),socket,"pi"]}))
        relay = {"command":sys.executable,"args":[str(root/"test/signed_channel_turn.py"),str(work)],"exposure":"direct"}
        (profile/"mcp.json").write_text(json.dumps({"mcpServers":{"messages":relay}}))
        (profile/"models.json").write_text(json.dumps({"providers":{"ollama":{
            "baseUrl":"http://127.0.0.1:11434/v1","api":"openai-completions","apiKey":"local",
            "models":[{"id":model,"name":model,"contextWindow":32768,"maxTokens":2048,"samplingParams":{"temperature":0}}]}}}))
        env = {"PATH":os.environ["PATH"], "HOME":str(profile), "TMPDIR":str(work),
               "PI_CODING_AGENT_DIR":str(profile), "PI_SKIP_VERSION_CHECK":"1"}
        command = [node,str(root/"test/pi-wake.mjs"),str(Path(shutil.which(binary) or binary).resolve()),
                   str(profile),str(db),"budget",caption,model]
        with (work/"pi-host.log").open("w") as log:
            subprocess.run(command,env=env,cwd=profile,stdout=log,stderr=subprocess.STDOUT,timeout=270,check=True)
        print("PASS native Pi with a local Ollama model woke and replied.",flush=True)
    finally:
        route.unlink(missing_ok=True)
        (work/"private-watch").unlink(missing_ok=True)
