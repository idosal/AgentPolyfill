"""Verify the native T3 thread receives its unsolicited turn with signed-in Codex."""
import json
import os
import re
import shlex
import shutil
import signal
import socket
import subprocess
import time


def run_t3(binary, work, project, server_env, overrides, log, prompt, inject, caption):
    home = work / "t3"
    settings = home / "userdata/settings.json"
    settings.parent.mkdir(parents=True)
    wrapper = work / "test-codex"
    wrapper.write_text("#!/bin/sh\nexec " + shlex.join([shutil.which("codex"),*overrides]) + ' "$@"\n')
    wrapper.chmod(0o700)
    settings.write_text(json.dumps({"providerInstances":{"codex":{"driver":"codex","enabled":True,
        "displayName":"Codex","config":{"setupMode":"existing","binaryPath":str(wrapper),
                                      "homePath":server_env["CODEX_HOME"]}}}}))
    env = {**server_env,"T3CODE_HOME":str(home),"T3CODE_TELEMETRY_ENABLED":"false","T3CODE_PORT_DISCOVERY":"0"}
    with socket.socket() as listener:
        listener.bind(("127.0.0.1",0))
        port = listener.getsockname()[1]
    def command(*args, timeout=15):
        return subprocess.run([binary,*args],cwd=project,env=env,stdout=subprocess.PIPE,stderr=log,
                              stdin=subprocess.DEVNULL,check=True,timeout=timeout,text=True).stdout
    proc = subprocess.Popen([binary,"serve","--host","127.0.0.1","--port",str(port),str(project)],
        cwd=project,env=env,stdin=subprocess.DEVNULL,stdout=log,stderr=log,start_new_session=True)
    try:
        for _ in range(45):
            try:
                command("project","list",timeout=4)
                break
            except (subprocess.CalledProcessError,subprocess.TimeoutExpired):
                if proc.poll() is not None:
                    raise RuntimeError("Private T3 server exited")
                time.sleep(.4)
        command("project","add",str(project))
        first = subprocess.run([binary,"thread","start","--provider","codex","--model","gpt-6.2-sol","--wait",
             str(project),prompt],cwd=project,env=env,stdin=subprocess.DEVNULL,capture_output=True,text=True,timeout=150)
        if first.returncode:
            raise RuntimeError("T3 initial model turn failed (exit %d)" % first.returncode)
        ref = re.search(r"\bThread (mcp:[\w-]+)",first.stderr+"\n"+first.stdout)
        if not ref or not (work/"private-watch").exists():
            raise RuntimeError("T3 initial thread did not pair")
        thread = ref.group(1)
        def history():
            h=json.loads(command("thread","show",thread,"--json"))
            assert h["thread"]["threadId"] == thread
            return h["messages"]
        before=history()
        inject()
        deadline=time.monotonic()+150
        while time.monotonic()<deadline:
            rows=history()[len(before):]
            if (any(r["role"]=="user" and "[mcp-events]" in r["text"] for r in rows)
                    and any(r["role"]=="assistant" for r in rows) and (work/"provider.jsonl").exists()):
                (work/"t3-wake-proof.json").write_text(json.dumps({"threadId":thread,
                    "newEventMessages":sum(r["role"]=="user" and "[mcp-events]" in r["text"] for r in rows),
                    "newAssistantMessages":sum(r["role"]=="assistant" for r in rows)}))
                print("PASS unsolicited T3 event and reply in its original thread history.",flush=True)
                return
            time.sleep(1)
        raise RuntimeError("T3 did not record the event and final reply in the original thread")
    finally:
        if proc.poll() is None:
            os.killpg(proc.pid,signal.SIGTERM)
            try:
                proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                os.killpg(proc.pid,signal.SIGKILL)
                proc.wait()
