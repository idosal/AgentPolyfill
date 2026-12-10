"""Verify an agent route and the original published app in a local Messages conversation."""
import argparse
import json
import os
from pathlib import Path
import plistlib
import shutil
import secrets
import subprocess
import sys
import tempfile
from contextlib import nullcontext
from uuid import uuid4
from channel_fixture import prepare_channel

hosts = {"codex": "Codex", "t3-codex": "T3 Code", "pi": "Pi", "opencode": "OpenCode",
         "copilot": "Copilot", "antigravity": "Antigravity", "cursor": "Cursor", "grok-bot": "Grok Bot"}
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("udid", help="booted iOS simulator with Apple's synthetic test conversation")
apps = parser.add_mutually_exclusive_group(required=True)
apps.add_argument("--doom", action="store_true", help="exercise the hosted Arcade server's shareware DOOM viewer")
apps.add_argument("--budget", type=Path, help="installed mcp-budget-allocator-server 2.0.4 executable")
apps.add_argument("--map", type=Path, help="installed mcp-map-server 2.0.4 executable for a received Cesium reply")
apps.add_argument("--qr", type=Path, help="unchanged ext-apps examples/qr-server/server.py")
parser.add_argument("--qr-python", type=Path, help="interpreter with the QR server's declared dependencies")
parser.add_argument("--expect-cesium-csp-error", action="store_true",
                    help="verify the specific known incompatibility; this is a diagnostic, not a rendering pass")
parser.add_argument("--retain-test-result", action="store_true", help="enable a two-hour encrypted recovery window for this private receiver run")
parser.add_argument("--agent", choices=["claude-hermes", *hosts], default="claude-hermes")
parser.add_argument("--host-bin", type=Path, help="executable for the selected agent CLI")
parser.add_argument("--codex-turn", action="store_true", help="use a real Codex CLI or T3 server turn with a loopback model")
parser.add_argument("--cursor-editor", action="store_true", help="exercise the native Cursor editor in a new private test workspace")
parser.add_argument("--grok-native", action="store_true", help="accept commands from the private Grok Bot through its normal local shell bridge")
parser.add_argument("--only-channel", choices=["claude","hermes"], help="run one of the two native channel adapters")
parser.add_argument("--ollama-model", help="exercise Pi or Hermes with a tool-capable Ollama model installed on this Mac")
parser.add_argument("--idle-codex", action="store_true", help="test a native unsolicited wake in Codex or T3")
parser.add_argument("--preview-cadence", action="store_true", help="measure Budget idle captures and test reopening the same bubble")
parser.add_argument("--codex-signed-in", action="store_true", help="use the installed Codex login and the fictional receiver conversation")
parser.add_argument("--signed-channel-turn", action="store_true", help="exercise the installed native Cursor, Antigravity, OpenCode or Copilot model with Budget")
parser.add_argument("--probe-doom-renderer", action="store_true", help="verify that the painted Arcade cover updates the received bubble; independent of gameplay")
parser.add_argument("--claude-code", action="store_true", help="run a signed-in Claude Code model on the fictional Budget request")
parser.add_argument("--hermes-python", type=Path, help="Hermes v0.23.4 environment with aiohttp")
parser.add_argument("--channel", required=True, type=Path, help="Anthropic's installed imessage/server.ts")
parser.add_argument("--bun", default=shutil.which("bun"))
parser.add_argument("--native-replies", action="store_true", help="capture real final-reply payloads locally")
parser.add_argument("--receiver", action="store_true", help="also send captured payloads through the simulator Messages transport")
parser.add_argument("--provider", choices=["blooio", "sendblue"], default="blooio")
parser.add_argument("--record", action="store_true", help="capture the receiver screen in the private evidence directory")
parser.add_argument("--release", action="store_true", help="build the receiver and its temporary sender in Release configuration")
parser.add_argument("--preview-artwork", type=Path, help="pinned public Budget Allocator PNG for testing the provider thumbnail")
parser.add_argument("--app-snapshot", action="store_true", help="verify a snapshot of the original Budget Allocator before opening its reply")
parser.add_argument("--optional-preview-domain", action="store_true", help="advertise an unused resource domain on the unchanged Budget HTML in the trace fixture")
parser.add_argument("--connect-in-chat", action="store_true", help="confirm first use through the received simulator conversation")
parser.add_argument("--module-cache", type=Path, help="reuse a dedicated Xcode module cache for the receiver builds")
parser.add_argument("--artifacts-parent", type=Path, default=Path("/private/tmp"), help="volume for private test builds and raw footage")
parser.add_argument("--demo-minutes", type=int, default=0, metavar="MINUTES",
                    help="keep the local gateway available for manual taps after a successful receiver test")
opts = parser.parse_args()
if opts.connect_in_chat and not (opts.only_channel in ("claude","hermes") and opts.agent == "claude-hermes"
        and opts.native_replies and opts.receiver and opts.budget and opts.provider == "sendblue" and not opts.claude_code):
    parser.error("--connect-in-chat requires one native Budget simulator test channel")
# A manually driven native model turn cannot be safely repeated to recover a UI test.
retain_test_result = opts.retain_test_result or (opts.receiver and (opts.grok_native or opts.cursor_editor))
if opts.cursor_editor and not (opts.signed_channel_turn and opts.agent == "cursor" and opts.host_bin):
    parser.error("--cursor-editor needs --agent cursor --signed-channel-turn and the Cursor editor executable")
if opts.grok_native and (opts.agent != "grok-bot" or not opts.budget or not (opts.receiver or opts.native_replies)):
    parser.error("--grok-native requires Grok Bot, Budget and native replies")
if opts.only_channel and (opts.agent != "claude-hermes" or not (opts.native_replies or opts.receiver) or not opts.budget):
    parser.error("--only-channel needs the native Claude/Hermes Budget configuration")
if opts.ollama_model and ((opts.agent != "pi" and opts.only_channel != "hermes") or not opts.budget):
    parser.error("--ollama-model requires Pi or Hermes with Budget")
if opts.idle_codex and not ((opts.agent == "codex" and opts.codex_turn) or (opts.agent in ("codex","t3-codex") and opts.codex_signed_in and opts.budget)):
    parser.error("--idle-codex requires a Codex turn or signed-in Codex with Budget")
if opts.preview_cadence and not (opts.budget and opts.app_snapshot and opts.receiver):
    parser.error("--preview-cadence requires a received Budget snapshot")
if opts.optional_preview_domain and not opts.app_snapshot:
    parser.error("--optional-preview-domain requires --app-snapshot")
if opts.signed_channel_turn and (opts.agent not in ("cursor","antigravity","copilot","opencode") or not opts.budget):
    parser.error("--signed-channel-turn requires Cursor, Antigravity, OpenCode or Copilot with --budget")
if opts.codex_turn and (opts.agent not in ("codex", "t3-codex") or (opts.agent == "t3-codex" and not opts.host_bin)):
    parser.error("--codex-turn needs --agent codex, or --agent t3-codex with --host-bin pointing to t3")
if opts.demo_minutes < 0 or opts.demo_minutes > 60 or (opts.demo_minutes and not opts.receiver):
    parser.error("--demo-minutes requires --receiver and accepts 0 through 60")
if opts.agent == "claude-hermes" and opts.only_channel != "claude" and not opts.hermes_python:
    parser.error("--hermes-python is required for the Hermes run")
if opts.agent != "claude-hermes" and not (opts.native_replies or opts.receiver):
    parser.error("Portable hosts need --native-replies or --receiver")
if opts.receiver:
    opts.native_replies = True
if opts.agent == "t3-codex" and opts.codex_signed_in and not (opts.idle_codex and opts.host_bin):
    parser.error("signed-in T3 requires --idle-codex and --host-bin")
if opts.codex_signed_in and (opts.agent not in ("codex","t3-codex") or not (opts.budget or opts.doom) or not opts.native_replies or opts.codex_turn):
    parser.error("--codex-signed-in needs native replies and a supported Codex or T3 test")
if opts.doom and not (opts.agent == "codex" and opts.native_replies and opts.provider == "sendblue"):
    parser.error("--doom needs --agent codex, --provider sendblue and --native-replies or --receiver")
if opts.probe_doom_renderer and not (opts.doom and opts.receiver):
    parser.error("--probe-doom-renderer needs --doom and --receiver")
if opts.claude_code and not (opts.agent == "claude-hermes" and opts.budget and opts.native_replies):
    parser.error("--claude-code requires --agent claude-hermes, --budget and --receiver or --native-replies")
if (opts.map and not opts.receiver) or (opts.expect_cesium_csp_error and not opts.map):
    parser.error("Use --map with --receiver, and --expect-cesium-csp-error only with --map")
if opts.preview_artwork and not (opts.budget and opts.native_replies):
    parser.error("--preview-artwork requires --budget and --native-replies or --receiver")
if opts.app_snapshot and not (opts.budget and opts.provider == "sendblue" and opts.native_replies and not opts.preview_artwork):
    parser.error("--app-snapshot needs --budget, --provider sendblue and native replies without publisher artwork")
apps_under_test = {
    "doom": ("get_game_by_id", "8dcaa6eec843d034a0a154f8b09533f0c645d8c8106a880ad3cabe5fe3cd8fd1"),
    "budget": ("get-budget-data", "858b3824beb23fe917da3ecafd0d4fabe0dd98ba38b05a328cf671100d28a619"),
    "map": ("show-map", "bf6431cf1e179d2d2e9f092fbd2947fe6de106e9ae403ebaa40c6f97501d3c1a"),
    "qr": ("generate_qr", "c899be4c51766769c2eca9d8ff1c197504c3729ae1047bda110f0e922373d385"),
}
server_name = "doom" if opts.doom else "qr" if opts.qr else "map" if opts.map else "budget"
tool_name, app_digest = apps_under_test[server_name]
tool_args = {}
if opts.doom:
    tool_args = {"gameId": "msdos_DOOM_1993"}
    captions = ["Open DOOM in Messages."]
elif opts.qr:
    if not opts.qr_python or opts.provider != "sendblue" or not opts.native_replies:
        parser.error("The result-image test needs --qr-python, --provider sendblue and --native-replies or --receiver")
    tool_args = {"text": "MCP-" + uuid4().hex[:12]}
    captions = ["Your QR code is ready."]
    if opts.agent == "claude-hermes":
        captions = ["Claude prepared your QR code.", "Your QR code is in MCP Apps."]
elif opts.agent == "claude-hermes":
    captions = ["Claude prepared your " + server_name + ".", "Your " + server_name + " is in MCP Apps."]
else:
    captions = [hosts[opts.agent] + " prepared your " + server_name + "."]
    if opts.preview_cadence:
        captions = ["Budget review " + uuid4().hex[:6].upper() + " from " + hosts[opts.agent] + "."]
inputs = [tool_args]
if opts.agent == "claude-hermes":
    inputs.append({"text": "MCP-" + uuid4().hex[:12]} if opts.qr else {})
if opts.only_channel:
    index = 0 if opts.only_channel == "claude" else 1
    captions, inputs = [captions[index]], [inputs[index]]
root = Path(__file__).resolve().parents[1]
fixtures = root / "test"
work = Path(tempfile.mkdtemp(prefix="imsg-", dir=opts.artifacts_parent))
print("Test evidence", work, flush=True)
peer = "+18885551212" if opts.native_replies else "test@example.invalid"
chat = "iMessage;-;" + peer
socket = str(work / "agent.sock")
wire = work / "wire.jsonl"
def save(name, data):
    path = work / name
    path.write_text(json.dumps(data))
    return path

arcade = "https://mcp-apps-arcade.idosalomon.workers.dev"
if opts.doom:
    upstream = {"url": arcade + "/mcp", "tools":[tool_name], "allowedHashes":[app_digest]}
else:
    upstream = {"command": sys.executable, "args": [str(fixtures / "trace-server.py"), str(wire),
                *(["--optional-preview-domain"] if opts.optional_preview_domain else []),
                str(opts.qr_python) if opts.qr else shutil.which("node"), str((opts.qr or opts.map or opts.budget).resolve()), "--stdio"]}
config = {"nativeDelivery":"gateway", "socket": socket, "chatId": chat, "serverName": server_name, "mcpServers": {server_name: upstream}}
if opts.optional_preview_domain:
    config["approvedDomains"] = ["https://preview-fixture.invalid"]
if opts.doom:
    config["approvedDomains"] = [arcade, "https://archive.org", "https://*.archive.org", "blob:"]
if opts.qr:
    config["approvedDomains"] = ["https://unpkg.com"]
if opts.map:
    config["approvedDomains"] = ["https://*.openstreetmap.org", "https://cesium.com", "https://*.cesium.com"]
if opts.native_replies:
    sender = {"channelId":"ch_fixture"} if opts.provider == "blooio" else {"fromNumber":"+12025550102"}
    config[opts.provider] = {**sender, "teamId":"ABCDE12345", "bundleId":"org.agentpolyfill.MCPApps.MessagesExtension"}
    # Exercise the same bare live-card configuration an operator starts with.
    if not (opts.qr or opts.app_snapshot or opts.doom):
        config[opts.provider]["preview"] = {"textTools":[tool_name]}
    if opts.preview_artwork:
        if opts.provider == "sendblue":
            config[opts.provider]["preview"]["appSnapshots"] = False
        from hashlib import sha256
        assert sha256(opts.preview_artwork.read_bytes()).hexdigest() == "42385d199c4b63ef0769bf30aaa62721b1f8be9e9a50127a3b50623755f927bc"
        config[opts.provider]["preview"]["imageUrl"] = ("https://raw.githubusercontent.com/modelcontextprotocol/ext-apps/"
            "87bcdc8cb626d214917f7485595169d1540db61d/examples/budget-allocator-server/screenshot.png")
channel, db = prepare_channel(root, work, opts.channel, opts.bun, socket, chat, peer)
if opts.agent != "claude-hermes":
    config["portableChannel"] = {"host": opts.agent, "channel": json.loads(channel.read_text())["channel"]}
if retain_test_result:
    if not opts.receiver:
        parser.error("--retain-test-result needs --receiver")
    config["resultRetention"] = {"hours": 2, "keyEnv": "MCP_TEST_RETENTION_KEY"}
    with open(work/"recovery.key", "x", opener=lambda path, flags: os.open(path, flags, 0o600)) as key:
        key.write(secrets.token_hex(32))
service = save("service.json", config)
home = work / "hermes"
(home / "plugins").mkdir(parents=True)
(home / "plugins/imessage-mcp-apps").symlink_to(root / "hermes", target_is_directory=True)
(home / "config.yaml").write_text(json.dumps({"plugins":{"enabled":["imessage-mcp-apps"],"entries":{
    "imessage-mcp-apps":{"settings":{"socket":socket}}}},"tools":{"tool_search":{"enabled":"off"}}}))

confirmation_process = None
def run(args, **options):
    global confirmation_process
    if opts.connect_in_chat and any(Path(str(arg)).name in ("claude-channel.mjs","hermes-channel.py") for arg in args):
        import time
        ready = work / "confirmation-adapter"
        options["env"]["MCP_TEST_CONFIRMATION_READY"] = str(ready)
        confirmation_process = subprocess.Popen(args, cwd=root, **options)
        for _ in range(3000):
            if ready.exists(): return
            if confirmation_process.poll() is not None: raise RuntimeError("Confirmation adapter ended before readiness")
            time.sleep(0.1)
        raise TimeoutError("Confirmation adapter did not become ready")
    subprocess.run(args, cwd=root, check=True, **options)
run(["npm", "run", "build"])
capture = work / "provider.jsonl"
preload = ["--import", str(fixtures / "capture-bubble.mjs")] if opts.native_replies else []
daemon_env = dict(os.environ)
if retain_test_result:
    daemon_env["MCP_TEST_RETENTION_KEY"] = (work/"recovery.key").read_text()
if opts.doom:
    daemon_env["MCP_ARCADE_TRACE"] = str(wire)
if opts.native_replies:
    daemon_env.update(MCP_BUBBLE_CAPTURE=str(capture), BLOOIO_API_KEY="fixture-only",
                      SENDBLUE_API_KEY_ID="fixture-id", SENDBLUE_API_SECRET_KEY="fixture-secret")
def invoke_agents():
    fixture_env = {**os.environ, "MCP_TEST_APP":server_name, "MCP_TEST_TOOL":tool_name, "MCP_TEST_PAIR_URL":pair}
    if opts.claude_code:
        from claude_code_turn import run_claude
        run_claude(root, channel, db, capture, captions[0])
    elif opts.only_channel != "hermes":
        run(["node", str(fixtures / "claude-channel.mjs"), str(channel), str(db), *([] if not opts.native_replies else ["native"])],
            env={**fixture_env, "MCP_TEST_CAPTION":captions[0], "MCP_TEST_TOOL_ARGS":json.dumps(inputs[0])})
    if not opts.native_replies:
        assert "Get Budget Data · 1" in (work / "outgoing").read_text()
    if opts.only_channel == "claude":
        return
    run([str(opts.hermes_python), str(fixtures / "hermes-channel.py")], env={
        **fixture_env, "HERMES_HOME": str(home), "PYTHONDONTWRITEBYTECODE":"1",
        "MCP_TEST_CAPTION":captions[-1], "MCP_TEST_TOOL_ARGS":json.dumps(inputs[-1]),
        "MCP_TEST_OLLAMA_MODEL":opts.ollama_model or "",
        "MCP_TEST_PEER":peer, "MCP_TEST_NATIVE":str(int(opts.native_replies)), "MCP_BUBBLE_CAPTURE":str(capture)})
with subprocess.Popen(["node", *preload, "agent-service.mjs", str(service)], env=daemon_env, cwd=root, stdout=subprocess.PIPE, text=True) as gateway:
    try:
        from receiver import owner_pairing_link
        pair = owner_pairing_link(gateway,root,service)
        assert pair.startswith("http://127.0.0.1:") and "/pair#" in pair
        dest = ["-destination", "id=" + opts.udid, "-parallel-testing-enabled", "NO"]
        if opts.native_replies:
            if opts.agent != "claude-hermes":
                code = gateway.stdout.readline().strip().removeprefix("One-use agent pairing code: ")
                assert len(code) == 43
                if opts.grok_native:
                    from grok_native import exercise
                    exercise(root,work,socket,code,db,captions[0])
                elif opts.signed_channel_turn:
                    from signed_channel_turn import exercise
                    binary = opts.host_bin or {"cursor":"cursor-agent","antigravity":"agy","copilot":"copilot","opencode":"opencode"}[opts.agent]
                    exercise(opts.agent, str(binary), root, work, socket, code, db, captions[0], editor=opts.cursor_editor)
                elif opts.codex_signed_in and opts.idle_codex:
                    from signed_idle import exercise
                    exercise(str(opts.host_bin or "codex"),root,work,socket,code,db,captions[0],host=opts.agent)
                elif opts.codex_signed_in:
                    from codex_turn import signed_in_turn
                    request = "Load shareware DOOM with gameId msdos_DOOM_1993" if opts.doom else "Please use Budget Allocator"
                    signed_in_turn(str(opts.host_bin or "codex"), root, work, socket, code, db, captions[0], tool_name, request)
                elif opts.codex_turn:
                    from codex_turn import exercise
                    exercise(opts.agent, str(opts.host_bin or "codex"), root, work, socket, code, db, server_name, tool_name, captions[0], tool_args, idle=opts.idle_codex)
                elif opts.agent in ("codex", "t3-codex"):
                    from portable_codex import exercise
                    exercise(opts.agent, root, work, socket, code, db, server_name, tool_name, captions[0], tool_args)
                elif opts.ollama_model:
                    from pi_local import exercise
                    exercise(str(opts.host_bin or "pi"),root,work,socket,code,db,captions[0],opts.ollama_model)
                elif opts.agent in ("pi", "opencode", "copilot"):
                    from portable_model import exercise
                    exercise(opts.agent, str(opts.host_bin or opts.agent), root, work, socket, code, db, server_name, tool_name, captions[0], tool_args)
                else:
                    run(["node", "test/portable-contract.mjs", opts.agent, socket, str(db), tool_name, captions[0],
                         server_name, json.dumps(tool_args)],
                        input=code, text=True, timeout=30)
            else:
                invoke_agents()
            replies = []
            for line in capture.read_text().splitlines():
                body = json.loads(line)
                if opts.provider == "blooio":
                    replies.append(body["imessage_app"])
                else:
                    card = body["app_card"]
                    assert card["extensionBundleId"] == config[opts.provider]["bundleId"] and card["teamId"] == config[opts.provider]["teamId"]
                    layout = card["layout"]
                    replies.append({"caption": layout["caption"], "subcaption": layout["subcaption"], "url": card["url"],
                                    "layout": "live" if card["interactive"] else "template",
                                    **({"image_url": layout["imageUrl"]} if "imageUrl" in layout else {})})

            assert [r["caption"] for r in replies] == captions
            assert len({r["url"] for r in replies}) == len(captions) and not (work / "outgoing").exists()
            from urllib.request import Request, urlopen
            from urllib.parse import urlsplit
            from hashlib import sha256
            pair_url = urlsplit(pair)
            origin = pair_url.scheme + "://" + pair_url.netloc
            board = sha256(pair_url.fragment.encode()).hexdigest()[:32]
            for reply, expected_args in zip(replies, inputs, strict=True):
                ref = urlsplit(reply["url"])
                assert ref.path.startswith("/result/" + board + "/") and not ref.fragment and not ref.query
                item = ref.path.rsplit("/", 1)[1]
                query = Request(origin + "/v/" + item + "/open", headers={"Authorization":"Bearer "+pair_url.fragment})
                launches = [json.load(urlopen(query))["url"] for _ in range(2)]
                assert len(set(launches)) == 1 and urlsplit(launches[0]).path == "/v/" + item + "/app"
                launch = urlsplit(launches[0])
                session_request = Request(origin + "/v/" + item + "/session", data=b"{}", headers={
                    "Origin":origin, "Content-Type":"application/json", "Authorization":"Bearer "+launch.fragment})
                session = json.load(urlopen(session_request))
                assert session["paired"] and session["tool"]["name"] == tool_name and session["result"]
                assert reply["subcaption"] and reply["subcaption"] != reply["caption"]
                if opts.doom:
                    assert session["args"] == tool_args and not session["result"].get("isError")
                    assert "msdos_DOOM_1993" in session["result"]["content"][0]["text"]
                    preview_url = origin + "/v/" + item + "/preview"
                    saved = json.load(urlopen(Request(preview_url, headers={"Authorization":"Bearer "+pair_url.fragment})))
                    assert "image" not in saved and "image_url" not in reply
                    print("PASS Arcade returned the DOOM result and the paired bubble uses its text fallback.", flush=True)
                if opts.app_snapshot:
                    if opts.optional_preview_domain:
                        assert "https://preview-fixture.invalid" in session["csp"]["resourceDomains"]
                    assert "image_url" not in reply and all(b["type"] != "image" for b in session["result"]["content"])
                    import time
                    deadline = time.monotonic() + 30
                    while True:
                        saved = json.load(urlopen(Request(origin + "/v/" + item + "/preview",
                                                    headers={"Authorization":"Bearer "+pair_url.fragment})))
                        if "image" in saved or time.monotonic() >= deadline:
                            break
                        time.sleep(0.15)
                    import base64
                    assert "image" in saved, "The offline renderer did not produce a preview before its deadline"
                    assert saved["image"]["mimeType"] == "image/png" and saved["image"]["data"] not in capture.read_text()
                    (work/("snapshot-"+item+".png")).write_bytes(base64.b64decode(saved["image"]["data"], validate=True))
                    from urllib.error import HTTPError
                    for token in ("wrong", launch.fragment):
                        try:
                            urlopen(Request(origin + "/v/" + item + "/preview", headers={"Authorization":"Bearer "+token}))
                        except HTTPError as error:
                            assert error.code == 403
                        else:
                            raise AssertionError("Snapshot requires the receiving conversation's pairing")
                    print("PASS private PNG from the original image-free app result; provider sent no artwork.", flush=True)
                if opts.qr:
                    assert "image_url" not in reply and expected_args["text"] not in capture.read_text()
                    original_image = next(b for b in session["result"]["content"] if b["type"] == "image")
                    assert original_image["data"] not in capture.read_text()
                    path = origin + "/v/" + item + "/preview"
                    from urllib.error import HTTPError
                    for token in ("wrong", launch.fragment):
                        try:
                            urlopen(Request(path, headers={"Authorization":"Bearer "+token}))
                        except HTTPError as error:
                            assert error.code == 403
                        else:
                            raise AssertionError("Preview requires the conversation pairing")
                    saved = json.load(urlopen(Request(path, headers={"Authorization":"Bearer "+pair_url.fragment})))
                    assert saved["image"] == {"mimeType":"image/png", "data":original_image["data"]}
                    assert session["args"] == expected_args
                    print("PASS original QR PNG matched the paired preview; provider received no image or QR payload.", flush=True)
                if opts.qr or opts.app_snapshot:
                    assert "preview" not in config[opts.provider]
                    assert reply["subcaption"] == (session["tool"].get("title") or tool_name)
                elif opts.budget:
                    assert "Default Budget: $100,000" in reply["subcaption"]
                if opts.preview_artwork: assert reply["image_url"] == config[opts.provider]["preview"]["imageUrl"]
                assert sha256(session["html"].encode()).hexdigest() == app_digest
                proxy_url = session["proxy"]
                assert urlsplit(proxy_url).hostname == "127.0.0.1"
                proxy = urlopen(proxy_url).read().decode()
                handshake = proxy.rsplit(")(", 1)[1].removesuffix(")</script>")
                host_origin, view_url, digest, sandbox = json.loads("[" + handshake + "]")
                assert host_origin == origin and digest == app_digest and sandbox == "allow-scripts allow-same-origin"
                assert urlsplit(view_url).hostname == "127.0.0.1"
                assert len({urlsplit(u).netloc for u in [origin, proxy_url, view_url]}) == 3
                with urlopen(view_url) as response:
                    assert sha256(response.read()).hexdigest() == app_digest
                    policy = response.headers["Content-Security-Policy"]
                    assert "'unsafe-eval'" not in policy and "'wasm-unsafe-eval'" not in policy
                    assert "default-src 'none'" in policy and "object-src 'none'" in policy
                    if opts.map:
                        assert set(session["csp"]["resourceDomains"]) == set(config["approvedDomains"])
                        assert set(session["csp"]["connectDomains"]) == set(config["approvedDomains"])
                save("view-policy.json", {"htmlSha256":app_digest, "distinctOrigins":3,
                    "sandbox":sandbox, "viewPolicy":policy.split("; frame-ancestors")[0]})
            print(f"PASS {len(captions)} agent replies captured locally, exact originals reopened.", flush=True)
        if not opts.native_replies:
            run(["xcodebuild", "-project", "ios/MCPApps.xcodeproj", "-scheme", "MCPApps", "-sdk", "iphonesimulator",
                 *dest, "-derivedDataPath", str(work / "build"), "build-for-testing"])
            products = work / "build/Build/Products"
            run(["xcrun", "simctl", "install", opts.udid, str(products / "Debug-iphonesimulator/MCPApps.app")])
            for test_case in ["card", "panel"]:
                plan = plistlib.loads(next(products.glob("MCPApps_*.xctestrun")).read_bytes())
                targets = ([t for c in plan["TestConfigurations"] for t in c["TestTargets"]] if "TestConfigurations" in plan
                           else [t for k,t in plan.items() if not k.startswith("__")])
                for target in targets:
                    target.setdefault("EnvironmentVariables", {}).update(MCP_PAIR_URL=pair, MCP_TEST_CARD=str(int(test_case=="card")),
                        MCP_RESULT_LABELS="Get Budget Data · 1|Get Budget Data · 2")
                with tempfile.NamedTemporaryFile(dir=products, suffix=".xctestrun") as private_plan:
                    private_plan.write(plistlib.dumps(plan)); private_plan.flush()
                    command = ["xcodebuild", "test-without-building", "-xctestrun", private_plan.name, *dest,
                               "-only-testing:MessagesHostTests/MessagesHostTests/testAgentResults",
                               "-resultBundlePath", str(work/(test_case+".xcresult"))]
                    if test_case == "panel":
                        run(command)
                        continue
                    # Start both agents only after Apple has staged the empty inbox. This exercises
                    # newly arriving tool calls in an already-paired chat and the live card refresh.
                    invoked = False
                    with subprocess.Popen(command, cwd=root, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                          text=True, bufsize=1) as test_process:
                        for line in test_process.stdout:
                            print(line, end="", flush=True)
                            if not invoked and "Added attachment named" in line and "Inbox in Messages composer" in line:
                                invoked = True
                                invoke_agents()
                        assert test_process.wait() == 0 and invoked
        def check_original_calls():
            records = [json.loads(line) for line in wire.read_text().splitlines()]
            assert len({record["pid"] for record in records}) == 1
            assert [r["method"] for r in records] == ["initialize"] + ["resources/read","tools/call"] * len(captions)
            print(f"PASS exactly {len(captions)} original calls on one MCP connection.", flush=True)
        from receiver import verify
        try:
            case = "cesium-csp" if opts.expect_cesium_csp_error else server_name
            if opts.probe_doom_renderer:
                case = "doom-probe"
            configuration = "Release" if opts.release else "Debug"
            from preview_observer import preview_observer
            from contextlib import ExitStack
            with ExitStack() as stack:
                if opts.connect_in_chat:
                    from enrollment_relay import enrollment_relay
                    os.environ["MCP_TEST_ENROLLMENT"] = stack.enter_context(enrollment_relay(work,db,opts.only_channel))
                if opts.preview_cadence:
                    os.environ["MCP_PREVIEW_PROBE"] = stack.enter_context(preview_observer(work,opts.udid))
                stack.enter_context(verify(root, work, opts.udid, pair, replies, case, opts.record, opts.module_cache, configuration,
                        opts.preview_artwork, qr_payloads=[args["text"] for args in inputs] if opts.qr else [],
                        qr_python=opts.qr_python, app_snapshot=opts.app_snapshot) if opts.receiver else nullcontext())
                if opts.demo_minutes:
                    check_original_calls()
                    print(f"Receiver demo ready for {opts.demo_minutes} minutes. Keep Messages open.", flush=True)
                    try:
                        gateway.wait(timeout=opts.demo_minutes * 60)
                    except subprocess.TimeoutExpired:
                        pass
        finally:
            check_original_calls()
            if opts.receiver and (opts.app_snapshot or opts.doom):
                # Preserve the last actual frame for comparison to the receiver pixels.
                import base64
                for entry in replies:
                    item = urlsplit(entry["url"]).path.split("/")[-1]
                    saved = json.load(urlopen(Request(origin + "/v/" + item + "/preview",
                                          headers={"Authorization":"Bearer "+pair_url.fragment})))
                    if saved.get("mirrored"):
                        assert saved["image"]["mimeType"] == "image/jpeg"
                        (work / ("last-frame-" + item + ".jpg")).write_bytes(base64.b64decode(saved["image"]["data"], validate=True))
    finally:
        if confirmation_process:
            (work / "confirmation-adapter.done").touch()
            try:
                confirmation_process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                confirmation_process.terminate()
                confirmation_process.wait(timeout=10)
            assert confirmation_process.returncode == 0, "Confirmation leaked into a model turn or adapter failed"
        gateway.terminate()
        try:
            gateway.wait(timeout=6)
        except subprocess.TimeoutExpired:
            gateway.kill()
