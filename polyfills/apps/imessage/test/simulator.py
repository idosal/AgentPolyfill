"""Build and test the Messages extension against a session from a trusted local MCP configuration."""
import argparse
import json
from pathlib import Path
import plistlib
import subprocess
import tempfile
from recording import recording

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("udid", help="A booted simulator with Apple's built-in test conversation")
parser.add_argument("config", type=Path)
parser.add_argument("server")
parser.add_argument("tool")
parser.add_argument("--args", default="{}")
parser.add_argument("--derived-data", type=Path, help="reuse a dedicated simulator build between cases")
parser.add_argument("--module-cache", type=Path, help="volume for Xcode's compiler module cache")
parser.add_argument("--record", action="store_true", help="record the test to its private evidence directory")
parser.add_argument("--agent-session", action="store_true", help="run conformance in the agent-backed owner profile")
parser.add_argument("--artifacts-parent", type=Path, help="volume for private test results and raw footage")
parser.add_argument("--case", dest="scenario", choices=["smoke", "conformance", "budget", "shader", "map", "debug", "raster", "lifecycle"], default="smoke")
opts = parser.parse_args()
if opts.agent_session and opts.scenario != "conformance":
    parser.error("--agent-session requires --case conformance")
root = Path(__file__).resolve().parents[1]
artifacts = Path(tempfile.mkdtemp(prefix="imessage-mcp-test-", dir=opts.artifacts_parent))
print("Xcode evidence", artifacts, flush=True)
destination = ["-destination", "id=" + opts.udid, "-parallel-testing-enabled", "NO"]
subprocess.run(["npm", "run", "build"], cwd=root, check=True)
derived = opts.derived_data or artifacts
subprocess.run(["xcodebuild", "-project", "ios/MCPApps.xcodeproj", "-scheme", "MCPApps",
                "-sdk", "iphonesimulator", "COMPILER_INDEX_STORE_ENABLE=NO",
                *(["SWIFT_ACTIVE_COMPILATION_CONDITIONS=$(inherited) MCP_NATIVE_CHAT_QA"] if opts.scenario == "debug" else []),
                *(["CLANG_MODULE_CACHE_PATH="+str(opts.module_cache)] if opts.module_cache else []), *destination,
                "-derivedDataPath", str(derived), "build-for-testing"], cwd=root, check=True)
products = derived / "Build/Products"
subprocess.run(["xcrun", "simctl", "install", opts.udid, str(products / "Debug-iphonesimulator/MCPApps.app")], check=True)

trace = artifacts / "events.jsonl"
if opts.scenario == "lifecycle":
    opts.config = artifacts / "fixture.json"
    opts.config.write_text(json.dumps({"mcpServers": {opts.server: {
        "command": "node", "args": [str(root / "test/lifecycle-server.mjs")],
        "env": {"MCP_LIFECYCLE_TRACE": str(trace)}
    }}}))
command = ["node", "gateway.mjs", str(opts.config.resolve()), opts.server, opts.tool, opts.args]
if opts.agent_session:
    socket = artifacts/"agent.sock"
    cfg = artifacts/"service.json"
    cfg.write_text(json.dumps({"socket":str(socket), "chatId":"local-conformance",
        "serverName":opts.server, "mcpServers":{opts.server:json.loads(opts.config.read_text())["mcpServers"][opts.server]}}))
    command = ["node", "agent-service.mjs", str(cfg)]
with subprocess.Popen(command,
                      stdout=subprocess.PIPE, cwd=root, text=True) as gateway:
    with tempfile.NamedTemporaryFile(dir=products, prefix="Session-", suffix=".xctestrun", delete=False) as plan_file:
        test_run = Path(plan_file.name)
    try:
        gateway.stdout.readline()
        launch = gateway.stdout.readline().strip()
        if not launch.startswith(("http://127.0.0.1:", "https://")):
            raise RuntimeError("Gateway did not provide a session")
        if opts.agent_session:
            launch = subprocess.check_output(["node", "test/open-conformance.mjs", str(socket), opts.tool, opts.args],
                                             input=launch, cwd=root, text=True).strip()
        run = plistlib.loads(next(products.glob("MCPApps_*.xctestrun")).read_bytes())
        if "TestConfigurations" in run:
            targets = [t for c in run["TestConfigurations"] for t in c["TestTargets"]]
        else:
            targets = [t for k, t in run.items() if not k.startswith("__")]
        for target in targets:
            target.setdefault("EnvironmentVariables", {}).update(MCP_TEST_URL=launch, MCP_TEST_APP=opts.scenario)
            if opts.agent_session:
                target["EnvironmentVariables"]["MCP_TEST_AGENT_SESSION"] = "1"
        test_run.write_bytes(plistlib.dumps(run))
        with recording(opts.record, opts.udid, artifacts):
            subprocess.run(["xcodebuild", "test-without-building", "-xctestrun", str(test_run),
                        "-only-testing:MessagesHostTests/MessagesHostTests/testPublishedView",
                        *destination, "-collect-test-diagnostics", "never", "-resultBundlePath", str(artifacts / "Messages.xcresult")], check=True)
        if opts.scenario == "lifecycle":
            events = [json.loads(line)["event"].split("/") for line in trace.read_text().splitlines()
                      if "event" in json.loads(line)]
            instances = [instance for _, instance, step in events if step == "ready"]
            assert len(instances) == 5
            for instance in instances:
                assert [step for _, key, step in events if key == instance] == ["ready", "teardown", "cleanup"]
            print("Graceful teardown acknowledged after 200 ms on protocol close, three toolbar closes, and Home.")
            print("On background:", [e[2] for e in events if e[1] == instances[-1]])
        if opts.scenario == "conformance":
            subprocess.run(["node", "test/conformance.mjs", opts.udid], cwd=root, check=True)
    finally:
        test_run.unlink(missing_ok=True)
        gateway.terminate()
        try:
            gateway.wait(timeout=5)
        except subprocess.TimeoutExpired:
            gateway.kill()
