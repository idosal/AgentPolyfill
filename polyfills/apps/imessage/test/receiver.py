"""Send captured provider payloads through Apple's two-participant Messages simulator."""
import base64
import fcntl
import http.client
import socket
import json
import plistlib
import shutil
import subprocess
import os
from uuid import UUID
from contextlib import contextmanager
from recording import recording


def owner_pairing_link(proc, root, config):
    if proc.stdout.readline().strip() != "Messages gateway ready.":
        raise RuntimeError("Gateway failed to start")
    return subprocess.check_output(["node","agent-service.mjs",str(config),"--print-pairing-link"], cwd=root, text=True).strip()


def agent_request(socket_path, path, data):
    class AgentSocket(http.client.HTTPConnection):
        def connect(self):
            self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
            self.sock.settimeout(self.timeout)
            self.sock.connect(socket_path)

    conn = AgentSocket("localhost", timeout=15)
    try:
        conn.request("POST", path, json.dumps(data), {"content-type": "application/json"})
        response = conn.getresponse()
        assert response.status == 200, (path, response.status)
        return json.load(response)
    finally:
        conn.close()


@contextmanager
def verify(root, work, udid, pair, replies, case="budget", record=False, module_cache=None, configuration="Debug", artwork=None, qr_payloads=(), qr_python=None, app_snapshot=False, before_tap_url=None, release_snapshot_url=None, keyboard_url=None, observe_focus=False):
    # The temporary sender install, test and restoration are one simulator operation.
    lock = os.path.join("/private/tmp", f"mcp-messages-receiver-{os.getuid()}-{UUID(udid)}.lock")
    with os.fdopen(os.open(lock, os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600),"r+") as fd:
        fcntl.flock(fd,fcntl.LOCK_EX)
        with verify_locked(root,work,udid,pair,replies,case,record,module_cache,configuration,artwork,qr_payloads,
                           qr_python,app_snapshot,before_tap_url,release_snapshot_url,keyboard_url,observe_focus):
            yield


@contextmanager
def verify_locked(root,work,udid,pair,replies,case,record,module_cache,configuration,artwork,qr_payloads,
                  qr_python,app_snapshot,before_tap_url,release_snapshot_url,keyboard_url,observe_focus):
    # Only the test copy contains sender controls. Restore the normal extension even on failure.
    ios = root / "ios"
    project = work / "sender"
    shutil.copytree(ios, project)
    source = project / "MessagesViewController.swift"
    text = source.read_text()
    anchor = "        poll?.cancel()\n        clear()"
    assert text.count(anchor) == 1
    # Model the provider's retrieval of the configured public image with the
    # identical, digest-checked bytes. The production receiver contains no asset.
    preview = base64.b64encode(artwork.read_bytes()).decode() if artwork else None
    native = [{**reply, **({"testImage":preview} if preview else {})} for reply in replies]
    payload = base64.b64encode(json.dumps(native).encode()).decode()
    fixture = (root/"test/ReceiverFixture.swift").read_text().replace("CAPTURED_REPLY_PAYLOADS", payload)
    if observe_focus:
        # Test the public responder path on the received canvas in the test-only copy.
        page = "let page = WKWebView(frame: .zero, configuration: config)"
        assert text.count(page) == 1
        text = text.replace(page, page + "\n            observeHardwareFocus(page)")
        fixture += "\n" + (root/"test/ReceiverKeyboardFixture.swift").read_text()
    if os.environ.get("MCP_PREVIEW_PROBE"):
        observer = json.dumps(os.environ["MCP_PREVIEW_PROBE"])
        for point, event in [("let image = try await page.takeSnapshot(configuration: config)", "capture"),
                              ("last = digest", "published")]:
            assert text.count(point) == 1
            text = text.replace(point, point + '\n                    URLSession.shared.dataTask(with: URL(string: ' + observer + ' + "/' + event + '")!).resume()')
    if case == "direct-native":
        # Route only the fixture endpoint's transport to the local server after native validation.
        direct=project/"DirectHost.swift"
        port=int(os.environ["MCP_DIRECT_TEST_PORT"])
        assert 0 < port <= 65535
        request="var req = URLRequest(url: endpoint)"
        original=direct.read_text()
        assert original.count(request)==1
        direct.write_text(original.replace(request,
            'var req = URLRequest(url: endpoint.absoluteString == "https://93.184.216.34/mcp" ? '
            f'URL(string:"http://127.0.0.1:{port}/mcp")! : endpoint)'))
        fixture += "\n" + (root/"test/DirectMailboxFixture.swift").read_text().replace("DIRECT_MAILBOX_URL",os.environ["MCP_TEST_DIRECT_MAILBOX"])
        fixture = fixture.replace("self?.sendFixture(payload)", "self?.deliverDirectFixture(index,payload)")
        tests=project/"Tests/MessagesHostTests.swift"
        tests.write_text(tests.read_text()+"\n"+(root/"test/DirectNativeReceiver.swift").read_text())
    source.write_text(text.replace(anchor, anchor + "\n        addFixtureControls()") + "\n" + fixture)
    dest = ["-destination", "id=" + udid, "-parallel-testing-enabled", "NO"]
    def build(folder, derived):
        log = work/(derived.name + ".log")
        with log.open("w") as output:
            result = subprocess.run(["xcodebuild", "build-for-testing", "-project", str(folder/"MCPApps.xcodeproj"),
                "-scheme", "MCPApps", "-configuration", configuration, "-sdk", "iphonesimulator",
                "COMPILER_INDEX_STORE_ENABLE=NO", "CLANG_MODULE_CACHE_PATH=" + str(module_cache or work/"ModuleCache"),
                *dest, "-derivedDataPath", str(derived)], stdout=output, stderr=subprocess.STDOUT)
        if result.returncode:
            raise RuntimeError(f"Xcode {configuration} test build failed. See {log}")
        return derived/"Build/Products"
    def install(products):
        subprocess.run(["xcrun", "simctl", "install", udid, str(products/(configuration+"-iphonesimulator")/"MCPApps.app")], check=True)
    normal = build(ios, work/"normal-build")
    control = os.environ.get("MCP_STANDALONE_VIEW") or os.environ.get("MCP_TEST_KEYBOARD_FOCUS")
    try:
        if control:
            from standalone_keyboard import install as install_control
            install_control(root, work, udid, module_cache)
        products = build(project, work/"sender-build")
        install(products)
        plan = plistlib.loads(next(products.glob("MCPApps_*.xctestrun")).read_bytes())
        targets = ([t for c in plan["TestConfigurations"] for t in c["TestTargets"]] if "TestConfigurations" in plan
                   else [v for k,v in plan.items() if not k.startswith("__")])
        for target in targets:
            target.setdefault("EnvironmentVariables", {}).update(MCP_PAIR_URL=pair, MCP_RECEIVER_APP=case,
                MCP_REPLY_CAPTIONS=json.dumps([reply["caption"] for reply in replies]))
            if case == "direct-native":
                target["EnvironmentVariables"]["MCP_TEST_DIRECT_MAILBOX"]=os.environ["MCP_TEST_DIRECT_MAILBOX"]
                target["EnvironmentVariables"]["MCP_DIRECT_RESUME"]=os.environ.get("MCP_DIRECT_RESUME","")
            if os.environ.get("MCP_TEST_ENROLLMENT"):
                target["EnvironmentVariables"]["MCP_TEST_ENROLLMENT"] = os.environ["MCP_TEST_ENROLLMENT"]
                target["EnvironmentVariables"]["MCP_PAIR_URL"] = ""
            if os.environ.get("MCP_PREVIEW_PROBE"):
                target["EnvironmentVariables"]["MCP_PREVIEW_PROBE"] = os.environ["MCP_PREVIEW_PROBE"]
            if os.environ.get("MCP_STANDALONE_VIEW"):
                target["EnvironmentVariables"]["MCP_STANDALONE_VIEW"] = os.environ["MCP_STANDALONE_VIEW"]
            if release_snapshot_url:
                target["EnvironmentVariables"]["MCP_TEST_RELEASE_SNAPSHOT"] = release_snapshot_url
            if before_tap_url:
                target["EnvironmentVariables"]["MCP_TEST_BEFORE_TAP"] = before_tap_url
            if keyboard_url:
                target["EnvironmentVariables"]["MCP_TEST_HARDWARE_KEYS"] = keyboard_url
            if all(reply.get("layout") == "live" for reply in replies):
                target["EnvironmentVariables"]["MCP_LIVE_REPLIES"] = "1"
                if app_snapshot or case in ("doom", "doom-probe"):
                    target["EnvironmentVariables"]["MCP_VERIFY_MIRROR"] = "1"
                if artwork or app_snapshot:
                    target["EnvironmentVariables"]["MCP_BUDGET_ARTWORK"] = "1"
            if all(reply.get("subcaption") for reply in replies):
                target["EnvironmentVariables"]["MCP_REPLY_PREVIEWS"] = json.dumps([reply["subcaption"] for reply in replies])
        runfile = products/"receiver.xctestrun"
        runfile.write_bytes(plistlib.dumps(plan))
        try:
            with recording(record, udid, work):
                subprocess.run(["xcodebuild", "test-without-building", "-xctestrun", str(runfile), *dest,
                    "-collect-test-diagnostics", "never", "-only-testing:MessagesHostTests/MessagesHostTests/" + ("testDirectNativeReply" if case == "direct-native" else "testConnectReceivedReply" if os.environ.get("MCP_TEST_ENROLLMENT") else "testReceivedAgentReply"),
                    *(["-only-testing:MessagesHostTests/MessagesHostTests/testGatewayOriginApproval"] if case == "direct-native" else []),
                    *(["-only-testing:MessagesHostTests/MessagesHostTests/testCompareStandaloneKeyboard"] if os.environ.get("MCP_STANDALONE_VIEW") else []),
                    *(["-only-testing:MessagesHostTests/MessagesHostTests/testCanvasKeyboardFocus"] if os.environ.get("MCP_TEST_KEYBOARD_FOCUS") else []),
                    "-resultBundlePath", str(work/"receiver.xcresult")], check=True)
        finally:
            runfile.unlink(missing_ok=True)
        if qr_payloads:
            # Decode actual screenshot pixels off-device. The sender contains no QR asset.
            media = work/"qr-media"
            subprocess.run(["xcrun","xcresulttool","export","attachments","--path",str(work/"receiver.xcresult"),
                            "--output-path",str(media),"--test-id","MessagesHostTests/testReceivedAgentReply()"], check=True)
            attachments = [a for t in json.loads((media/"manifest.json").read_text()) for a in t["attachments"]]
            for index, expected in enumerate(qr_payloads):
                shots = []
                for title in (f"Before tapping received reply {index}", f"Original QR web view {index}"):
                    shot, = [a for a in attachments if a["suggestedHumanReadableName"].startswith(title+"_")
                             and a["exportedFileName"].endswith(".png")]
                    shots.append(str(media/shot["exportedFileName"]))
                subprocess.run([str(qr_python), str(root/"test/verify-qr.py"), expected, *shots], check=True)
        # The simulator keeps the conversation in Messages' process. Replacing a running
        # extension invalidates its registration until that process is relaunched.
        yield
    finally:
        if control:
            subprocess.run(["xcrun", "simctl", "uninstall", udid, "org.agentpolyfill.keyboard-control"], check=False)
        install(normal)
        for build_output in ["normal-build", "sender-build", "ModuleCache"]:
            shutil.rmtree(work/build_output, ignore_errors=True)
