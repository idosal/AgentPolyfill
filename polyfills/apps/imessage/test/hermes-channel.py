"""Drive Hermes's real BlueBubbles HTTP adapter and model loop against local test peers."""
import os
import asyncio
import importlib.util
import json
from pathlib import Path
import socket
import subprocess
import uuid

from aiohttp import ClientSession, web
from gateway.config import PlatformConfig
from gateway.session_context import clear_session_vars, set_session_vars
from hermes_cli.plugins import discover_plugins
from plugins.platforms.bluebubbles.adapter import BlueBubblesAdapter
from run_agent import AIAgent

root = Path(__file__).resolve().parents[4]
spec = importlib.util.spec_from_file_location("local_model", root / "tools/hermes/fake_model.py")
model = importlib.util.module_from_spec(spec)
spec.loader.exec_module(model)
peer = os.environ.get("MCP_TEST_PEER", "test@example.invalid")
chat = "iMessage;-;" + peer
native = os.environ.get("MCP_TEST_NATIVE") == "1"
app_kind = os.environ.get("MCP_TEST_APP", "budget")
tool = os.environ.get("MCP_TEST_TOOL", "show-map" if app_kind == "map" else "get-budget-data")
tool_args = json.loads(os.environ.get("MCP_TEST_TOOL_ARGS", "{}"))
caption = os.environ.get("MCP_TEST_CAPTION", f"Your {app_kind} is in MCP Apps.")
local_model = os.environ.get("MCP_TEST_OLLAMA_MODEL")
prompt = f"Show my {app_kind}."
if local_model:
    prompt += f" Call imessage_{tool} once with empty arguments. After it succeeds, answer with exactly this sentence: {caption}"

async def main():
    endpoint = None if local_model else model.serve()
    reply = asyncio.get_running_loop().create_future()
    model.RULES.extend([
        {"when": {"last_role": "user", "contains": prompt}, "reply": {"tool": "imessage_" + tool, "args": tool_args}},
        {"when": {"last_role": "tool", "contains": "messages_app"}, "reply": {"text": caption}},
    ])
    if native:
        model.RULES.extend([
            {"when":{"last_role":"user","contains":"Continue."}, "reply":{"tool":"imessage_delivery_status","args":{}}},
            {"when":{"last_role":"tool","contains":"submitted"}, "reply":{"text":"The card was submitted."}},
        ])
    discover_plugins()

    async def bluebubbles_api(request):
        if request.path == "/api/v1/message/text":
            data = await request.json()
            if not reply.done():
                reply.set_result(data)
        return web.json_response({"status": 200, "data": {"guid": "fixture-response"}})

    app = web.Application()
    app.router.add_route("*", "/{path:.*}", bluebubbles_api)
    runner = web.AppRunner(app)
    await runner.setup()
    site = web.TCPSite(runner, "127.0.0.1", 0)
    await site.start()
    public_port = runner.addresses[0][1]
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        port = listener.getsockname()[1]
    factory = BlueBubblesAdapter
    if native:
        from gateway.platform_registry import platform_registry
        factory = platform_registry.get("bluebubbles").adapter_factory
        assert factory is not BlueBubblesAdapter, "native reply adapter must be registered"
    adapter = factory(PlatformConfig(enabled=True, extra={
        "server_url": f"http://127.0.0.1:{public_port}", "password": "fixture-only",
        "webhook_host": "127.0.0.1", "webhook_port": port, "send_read_receipts": False,
    }))
    sid = str(uuid.uuid4())
    def run_agent(event):
        source = event.source
        assert source.chat_id == chat and source.user_id == peer
        session = {"platform": source.platform.value, "chat_id": source.chat_id, "user_id": source.user_id,
                   "chat_type": source.chat_type}
        tokens = set_session_vars(**session, session_key="test-session", session_id=sid, turn_event=event)
        try:
            agent = AIAgent(model=local_model or "scripted", provider="custom", api_key="fixture",
                            base_url="http://127.0.0.1:11434/v1" if local_model else f"http://127.0.0.1:{endpoint.server_address[1]}/v1",
                            session_id=sid, gateway_session_key="test-session", **session,
                            enabled_toolsets=["imessage-mcp-apps"], skip_context_files=True, skip_memory=True,
                            skip_background_review=True, quiet_mode=True, max_iterations=3)
            result = agent.run_conversation(event.text)
            # Check the public result as seen on the model's second turn.
            if event.text == prompt and not local_model:
                assert any("messages_app" in str(m["content"]) for req in model.REQUESTS
                           for m in req.get("messages", []) if m.get("role") == "tool")
            return result["final_response"]
        finally:
            clear_session_vars(tokens)
    leaked_confirmation = False
    async def handle(event):
        nonlocal leaked_confirmation
        if event.text.startswith("Connect MCP Apps "):
            leaked_confirmation = True
            return ""
        return await asyncio.to_thread(run_agent, event)

    async def await_confirmations():
        path = os.environ.get("MCP_TEST_CONFIRMATION_READY")
        if not path:
            return
        Path(path).write_text(adapter._webhook_register_url)
        while not Path(path + ".done").exists():
            await asyncio.sleep(0.1)
        assert not leaked_confirmation

    adapter.set_authorization_check(lambda sender, chat_type, chat_id, **kwargs: sender == peer and chat_type == "dm" and chat_id == chat)  # isolated fixture conversation
    adapter.set_message_handler(handle)
    try:
        capture = Path(os.environ["MCP_BUBBLE_CAPTURE"]) if native else None
        def submissions():
            return len(capture.read_text().splitlines()) if capture and capture.exists() else 0
        before = submissions()
        assert await adapter.connect()
        if os.environ.get("MCP_TEST_CONFIRMATION_ONLY"):
            await await_confirmations()
            return
        async with ClientSession() as client:
            async with client.post(adapter._webhook_register_url, json={"type": "new-message", "data": {
                "guid": str(uuid.uuid4()), "text": prompt, "handle": {"address": peer},
                "isFromMe": False, "chats": [{"guid": chat}],
            }}) as response:
                assert response.status == 200
        if native:
            for _ in range(1800 if local_model else 200):
                if submissions() > before or reply.done():
                    break
                await asyncio.sleep(0.1)
            assert submissions() == before + 1 and not reply.done(), "expected one native Hermes reply and no text duplicate"
            if not local_model and os.environ.get("MCP_TEST_PAIR_URL"):
                marker = "approved-hermes-" + str(uuid.uuid4())
                subprocess.run(["node", str(Path(__file__).with_name("set-approved-context.mjs")), marker], check=True)
                async with ClientSession() as client:
                    async with client.post(adapter._webhook_register_url, json={"type":"new-message","data":{
                        "guid":str(uuid.uuid4()), "text":"Continue.", "handle":{"address":peer},
                        "isFromMe":False, "chats":[{"guid":chat}]}}) as response:
                        assert response.status == 200
                await asyncio.wait_for(reply, 30)
                history = model.REQUESTS[-1]["messages"]
                assert any("submitted" in str(m["content"]) for m in history if m["role"] == "tool")
                print("PASS Hermes read the original card status in its next admitted turn")
                assert any(marker in str(m["content"]) and m["role"] == "user" for m in history)
                assert all(marker not in str(m["content"]) for m in history if m["role"] == "system")
                print("PASS next Hermes model request received approved app data as user-level context")
        else:
            result = await asyncio.wait_for(reply, 20)
            assert result["chatGuid"] == chat and "budget is in MCP Apps" in result["message"], result
        await await_confirmations()
        print("PASS BlueBubbles webhook -> Hermes model -> MCP tool -> final iMessage reply")
    finally:
        await adapter.disconnect()
        await runner.cleanup()
        if endpoint:
            endpoint.shutdown()

asyncio.run(main())
