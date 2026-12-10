"""Hermes tools for the original MCP server on one paired iMessage conversation."""
import asyncio
import hashlib
import http.client
import re
import json
import socket
import time
from collections import OrderedDict
from threading import Lock

class LocalConnection(http.client.HTTPConnection):
    def __init__(self, path, timeout):
        super().__init__("localhost", timeout=timeout)
        self.path = path

    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.settimeout(self.timeout)
        self.sock.connect(self.path)

def request(path, endpoint, data, timeout=120):
    client = LocalConnection(path, timeout)
    try:
        client.request("POST", endpoint, json.dumps(data), {"Content-Type": "application/json"})
        response = client.getresponse()
        if response.status != 200:
            raise ValueError("Invocation unavailable")
        return json.load(response)
    finally:
        client.close()

def register(ctx):
    from agent.delegation_context import is_delegated_child_context
    from gateway.session_context import bound_session_env
    from tools.approval_context import _approval_tool_call_id

    path = ctx.get_config("socket", "")
    catalog = request(path, "/catalog", {})

    if catalog.get("nativeReplies"):
        register_native_transport(ctx, path, catalog["chatId"])
    recent_turns = OrderedDict()
    turn_lock = Lock()

    def delivery_status(_args, **_):
        sid = bound_session_env("HERMES_SESSION_ID")
        chat = bound_session_env("HERMES_SESSION_CHAT_ID")
        if (not sid or is_delegated_child_context() or not bound_session_env("HERMES_SESSION_ACTOR_ID")
                or chat != catalog["chatId"] or bound_session_env("HERMES_SESSION_PLATFORM") != "bluebubbles"):
            return json.dumps({"error":"Use the paired iMessage conversation."})
        with turn_lock:
            previous = recent_turns.get(sid)
        if not previous or time.monotonic() >= previous[1]:
            return json.dumps({"cards":[]})
        try:
            return json.dumps(request(path,"/reply-status",{"chatId":chat,"turn":previous[0]}))
        except (OSError, ValueError, http.client.HTTPException):
            return json.dumps({"error":"Delivery status unavailable."})

    if catalog.get("nativeReplies"):
        name = "imessage_delivery_status"
        ctx.register_tool(name=name,toolset="imessage-mcp-apps",schema={"name":name,
            "description":"Read the delivery status of the last app reply in this iMessage session.",
            "parameters":{"type":"object","properties":{}}},handler=delivery_status)

    def context_scope(session_id):
        return "hermes:" + hashlib.sha256(session_id.encode()).hexdigest()

    def app_context(session_id=None, **_):
        chat = bound_session_env("HERMES_SESSION_CHAT_ID")
        if (not session_id or session_id != bound_session_env("HERMES_SESSION_ID")
                or is_delegated_child_context() or not bound_session_env("HERMES_SESSION_ACTOR_ID")
                or bound_session_env("HERMES_SESSION_PLATFORM") != "bluebubbles" or chat != catalog["chatId"]):
            return None
        try:
            data = request(path, "/model-context", {"chatId": chat, "agentSession": context_scope(session_id)}, timeout=2)
        except (OSError, ValueError, http.client.HTTPException):
            return None
        if data.get("context"):
            return {"context":"User-approved MCP app data: " + json.dumps(data["context"], ensure_ascii=False)}
        return None

    ctx.register_hook("pre_llm_call", app_context)

    def run(descriptor, args):
        chat = bound_session_env("HERMES_SESSION_CHAT_ID")
        sid = bound_session_env("HERMES_SESSION_ID")
        actor = bound_session_env("HERMES_SESSION_ACTOR_ID")
        call_id = _approval_tool_call_id.get()
        if (is_delegated_child_context() or bound_session_env("HERMES_SESSION_PLATFORM") != "bluebubbles"
                or chat != catalog["chatId"] or not actor or not sid or not call_id):
            return json.dumps({"error": "Use this tool in its paired iMessage conversation."})
        turn = None
        if catalog.get("nativeReplies"):
            from gateway.session_context import _SESSION_TURN_EVENT
            event = _SESSION_TURN_EVENT.get()
            if not event or not event.message_id or event.source.chat_id != chat:
                return json.dumps({"error": "No inbound iMessage for this tool call."})
            turn = "hermes:" + str(event.message_id)
        try:
            result = request(path, "/invoke", {"chatId": chat, "callId": "hermes:" + sid + ":" + call_id,
                "turn": turn, "agentSession": context_scope(sid), "tool": descriptor["name"], "args": args, "descriptor": descriptor})
        except (OSError, ValueError, http.client.HTTPException):
            return json.dumps({"error": "Invocation unavailable. Do not repeat the tool to recover a delivery."})
        value = result["result"]
        if "invocation" in result:
            item = result["invocation"]
            notice = item["label"] + " is in this conversation's paired MCP Apps inbox."
            if catalog.get("nativeReplies"):
                with turn_lock:
                    recent_turns[sid] = (turn,time.monotonic()+3600)
                    recent_turns.move_to_end(sid)
                    if len(recent_turns) > 128: recent_turns.popitem(last=False)
                notice = "The final reply to this iMessage will open " + item["label"] + "."
            value = {**value, "messages_app": notice}
        return json.dumps(value, ensure_ascii=False)

    for descriptor in catalog["tools"]:
        original = descriptor["name"]
        alias = original
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,55}", original) or original.startswith("hash_"):
            alias = "hash_" + hashlib.sha256(original.encode()).hexdigest()[:48]
        if catalog.get("nativeReplies") and alias == "delivery_status":
            alias = "hash_" + hashlib.sha256(original.encode()).hexdigest()[:48]
        name = "imessage_" + alias
        schema = {"name": name, "description": descriptor.get("description") or descriptor["name"],
                  "parameters": descriptor["inputSchema"]}
        ctx.register_tool(name=name, toolset="imessage-mcp-apps", schema=schema,
                          handler=lambda args, _tool=descriptor, **_: run(_tool, args))

def register_native_transport(ctx, path, paired_chat):
    from gateway.platforms.base import SendResult
    from plugins.platforms.bluebubbles import adapter as bluebubbles

    # Only the gateway's final-response path attaches this marker. Interim text, attachments,
    # other chats and ordinary answers keep the upstream BlueBubbles transport.
    final_event = object()

    class NativeReplyAdapter(bluebubbles.BlueBubblesAdapter):
        async def handle_message(self, event):
            source = event.source
            if isinstance(event.text, str) and re.fullmatch(r"Connect MCP (?:Apps [A-Za-z0-9_-]{22}|Direct [A-Za-z0-9_-]{32} [A-Za-z0-9_-]{87} [A-Za-z0-9_-]{43})", event.text):
                if (source.chat_id == paired_chat and paired_chat == "iMessage;-;" + str(source.user_id)
                        and source.chat_type == "dm" and event.message_id
                        and self._is_sender_authorized(source.user_id, source.chat_type, paired_chat) is True):
                    await asyncio.to_thread(request, path, "/receiver-confirm", {
                        "chatId": paired_chat, "actor": source.user_id, "text": event.text,
                    })
                return
            await super().handle_message(event)

        async def send_final_ledgered(self, event, session_key, text_content, metadata, **options):
            if event.source.chat_id == paired_chat and event.message_id:
                metadata = {**(metadata or {}), final_event: str(event.message_id)}
            return await super().send_final_ledgered(event, session_key, text_content, metadata, **options)

        async def send(self, chat_id, content, reply_to=None, metadata=None):
            message_id = (metadata or {}).get(final_event)
            if chat_id == paired_chat and message_id:
                try:
                    result = await asyncio.to_thread(request, path, "/reply", {
                        "chatId": chat_id, "turn": "hermes:" + message_id, "text": content,
                    })
                except (OSError, ValueError, http.client.HTTPException):
                    return SendResult(success=False, error="MCP Apps reply status unavailable.")
                if result["handled"]:
                    if result["status"] in ("submitted","delivered"):
                        return SendResult(success=True)
                    return SendResult(success=False, error="Native iMessage " + result["status"] + ".")
            return await super().send(chat_id, content, reply_to, metadata)

    class PlatformRegistration:
        def register_platform(self, **settings):
            # Preserve the upstream platform's sender admission, credentials and setup.
            ctx.register_platform(**{**settings, "adapter_factory": NativeReplyAdapter})

    bluebubbles.register(PlatformRegistration())
