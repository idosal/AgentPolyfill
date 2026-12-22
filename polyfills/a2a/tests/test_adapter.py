"""Exercise the adapter against the official SDK's JSON-RPC transport."""

import asyncio
import json
import tempfile
import unittest
from datetime import datetime
from pathlib import Path
from unittest.mock import patch

import httpx

from agentpolyfill_a2a.agent import STRUCTURED, AdapterError, Agent, limit_response
from agentpolyfill_a2a.server import EXT, REV, Adapter

URL = "https://agent.example"
META = {
    "io.modelcontextprotocol/protocolVersion": REV,
    "io.modelcontextprotocol/clientCapabilities": {"extensions": {EXT: {}}, "elicitation": {"form": {}}},
}


class Remote:
    def __init__(self):
        self.requests = []
        self.extensions = [{"uri": STRUCTURED}]
        self.messages = []
        self.binding = URL + "/rpc"
        self.task = {"id": "remote", "contextId": "context", "status": {"state": "TASK_STATE_WORKING"}}
        self.immediate = False

    def ask(self, number, request_id=None, repeated=False):
        tag = {"type": "input_schema", "id": request_id or f"read-{number}"}
        schema = {
            "title": "read",
            "type": "object",
            "properties": {
                "option": {"type": "string", "oneOf": [{"const": "once", "title": "Allow once"}]},
                "seq": {"type": "integer", "const": number},
            },
            "required": ["option", "seq"],
        }
        self.task["status"] = {
            "state": "TASK_STATE_INPUT_REQUIRED",
            "message": {
                "messageId": "reissued" if repeated else f"prompt-{number}",
                "role": "ROLE_AGENT",
                "parts": [
                    {"data": {"toolCall": {"id": "read"}}},
                    {"text": "Allow this read?"},
                    {"data": schema, "metadata": {STRUCTURED: tag}},
                ],
            },
        }

    def http(self, request):
        self.requests.append(request)
        if request.method == "GET":
            return httpx.Response(
                200,
                json={
                    "name": "Reader",
                    "version": "1",
                    "description": "Read two swatches",
                    "supportedInterfaces": [
                        {"url": self.binding, "protocolBinding": "JSONRPC", "protocolVersion": "1.0"}
                    ],
                    "capabilities": {"extensions": self.extensions},
                    "defaultInputModes": ["text/plain"],
                    "defaultOutputModes": ["text/plain"],
                    "skills": [],
                },
            )
        call = json.loads(request.content)
        if call["method"] == "SendMessage":
            self.messages.append(call["params"]["message"])
            result = {"task": self.task}
            if self.immediate:
                result = {
                    "message": {"messageId": "answer", "role": "ROLE_AGENT", "parts": [{"text": "Ready."}]}
                }
        elif call["method"] == "GetTask":
            result = self.task
        elif call["method"] == "CancelTask":
            self.task["status"] = {"state": "TASK_STATE_CANCELED"}
            result = self.task
        else:
            raise AssertionError(call["method"])
        return httpx.Response(200, json={"jsonrpc": "2.0", "id": call["id"], "result": result})


class AdapterTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.remote = Remote()
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.http = httpx.AsyncClient(transport=httpx.MockTransport(self.remote.http))
        self.addAsyncCleanup(self.http.aclose)
        self.reconnect()

    def reconnect(self):
        self.adapter = Adapter(Agent(self.http, URL), Path(self.dir.name))
        self.addCleanup(self.adapter.db.close)

    async def call(self, method, **params):
        return await self.adapter.dispatch(method, {"_meta": META, **params})

    async def start(self):
        return await self.call("tools/call", name="delegate", arguments={"message": "Read two swatches."})

    async def test_a_slow_reply_does_not_block_another_handle_or_allow_a_replay(self):
        first, second = (await self.start())["taskId"], (await self.start())["taskId"]
        self.remote.ask(1)
        (key,) = (await self.call("tasks/get", taskId=first))["inputRequests"]
        answers = {key: {"action": "accept", "content": {"option": "once"}}}
        original = self.adapter
        self.reconnect()
        self.adapter.db.execute("PRAGMA busy_timeout = 100")
        started, resume = asyncio.Event(), asyncio.Event()

        async def slow_send(message):
            started.set()
            await resume.wait()
            raise TimeoutError

        with patch.object(original.agent, "send", slow_send):
            pending = asyncio.create_task(original.dispatch(
                "tasks/update", {"_meta": META, "taskId": first, "inputResponses": answers}
            ))
            try:
                await asyncio.wait_for(started.wait(), 2)
                self.assertFalse(original.db.in_transaction)
                await self.call("tasks/update", taskId=second, inputResponses=answers)
                with self.assertRaisesRegex(AdapterError, "unconfirmed"):
                    await self.call("tasks/update", taskId=first, inputResponses=answers)
            finally:
                resume.set()
                with self.assertRaises(TimeoutError):
                    await pending
        self.reconnect()
        with self.assertRaisesRegex(AdapterError, "unconfirmed"):
            await self.call("tasks/update", taskId=first, inputResponses=answers)
        self.assertEqual(len(self.remote.messages), 3)

    async def test_a_reply_the_agent_refused_or_never_got_can_be_sent_again(self):
        handle = (await self.start())["taskId"]
        self.remote.ask(1)
        (key,) = (await self.call("tasks/get", taskId=handle))["inputRequests"]
        answers = {key: {"action": "accept", "content": {"option": "once"}}}
        serve = self.remote.http

        def failing(fail):
            def http(request):
                if request.method == "POST" and json.loads(request.content)["method"] == "SendMessage":
                    return fail(request)
                return serve(request)
            return http

        def dropped(kind):
            def fail(request):
                raise kind("failed", request=request)
            return fail

        def error(code):
            return lambda request: httpx.Response(200, json={
                "jsonrpc": "2.0", "id": json.loads(request.content)["id"], "error": {"code": code, "message": "no"}})

        refused = [dropped(httpx.ConnectError), error(-32600), error(-32602), error(-32004),
                   *(lambda request, status=status: httpx.Response(status) for status in (401, 403, 429))]
        for number, fail in enumerate(refused):
            with self.subTest(refused=number):
                self.http._transport = httpx.MockTransport(failing(fail))
                with self.assertRaisesRegex(AdapterError, "did not take this reply"):
                    await self.call("tasks/update", taskId=handle, inputResponses=answers)
        self.assertEqual(len(self.remote.messages), 1)
        self.http._transport = httpx.MockTransport(serve)
        self.reconnect()
        await self.call("tasks/update", taskId=handle, inputResponses=answers)
        await self.call("tasks/update", taskId=handle, inputResponses=answers)
        self.assertEqual(len(self.remote.messages), 2)

        # The agent may have acted on any of these, so the reply is not sent again.
        self.http.event_hooks = {"response": [limit_response]}
        uncertain = [dropped(httpx.ReadTimeout), dropped(httpx.ConnectTimeout), dropped(httpx.ReadError),
                     dropped(httpx.RemoteProtocolError), error(-32603), error(-32006), error(-32099),
                     lambda request: httpx.Response(200, text="not JSON"),
                     lambda request: httpx.Response(200, headers={"content-length": "9" * 9}),
                     *(lambda request, status=status: httpx.Response(status) for status in (500, 502, 503, 504))]
        for number, fail in enumerate(uncertain, 2):
            self.remote.ask(number)
            (key,) = (await self.call("tasks/get", taskId=handle))["inputRequests"]
            answers = {key: {"action": "accept", "content": {"option": "once"}}}
            with self.subTest(uncertain=number - 2):
                self.http._transport = httpx.MockTransport(failing(fail))
                with self.assertRaises(Exception) as failed:
                    await self.call("tasks/update", taskId=handle, inputResponses=answers)
                self.assertNotIn("did not take", str(failed.exception))
                self.http._transport = httpx.MockTransport(serve)
                with self.assertRaisesRegex(AdapterError, "unconfirmed"):
                    await self.call("tasks/update", taskId=handle, inputResponses=answers)
                self.assertEqual(len(self.remote.messages), 2)

    async def test_two_questions_replay_and_artifact(self):
        created = await self.start()
        self.assertEqual(created["resultType"], "task")
        handle = created["taskId"]

        async def poll():
            return await self.call("tasks/get", taskId=handle)

        async def answer(key, choice="once"):
            return await self.call(
                "tasks/update",
                taskId=handle,
                inputResponses={key: {"action": "accept", "content": {"option": choice}}},
            )

        self.remote.ask(1)
        view = await poll()
        (first,) = view["inputRequests"]
        form = view["inputRequests"][first]["params"]["requestedSchema"]
        self.assertEqual(list(form["properties"]), ["option"])
        self.assertEqual(form["required"], ["option"])
        self.assertNotIn("title", form)
        self.assertEqual(form["properties"]["option"]["oneOf"][0]["title"], "Allow once")
        with self.assertRaises(AdapterError):
            await answer(first, "made-up")
        await answer(first)
        self.reconnect()
        await answer(first)  # The agent can acknowledge a send before its next transition.
        self.assertEqual(len(self.remote.messages), 2)

        self.remote.ask(2)
        (second,) = (await poll())["inputRequests"]
        self.assertNotEqual(first, second)
        await answer(first)
        self.assertEqual(len(self.remote.messages), 2)
        self.assertEqual(list((await poll())["inputRequests"]), [second])
        await answer(second)
        replies = self.remote.messages[1:]
        for seq, msg in enumerate(replies, 1):
            self.assertEqual(
                msg["parts"],
                [
                    {
                        "data": {"seq": seq, "option": "once"},
                        "metadata": {STRUCTURED: {"type": "structured_input", "id": f"read-{seq}"}},
                    }
                ],
            )
            self.assertEqual(
                (msg["taskId"], msg["contextId"], msg["extensions"]), ("remote", "context", [STRUCTURED])
            )
        self.assertNotEqual(replies[0]["messageId"], replies[1]["messageId"])
        self.remote.task.update(
            status={"state": "TASK_STATE_COMPLETED"},
            artifacts=[{"artifactId": "swatch", "parts": [{"text": "blue / green"}]}],
        )
        self.assertEqual((await poll())["result"]["content"], [{"type": "text", "text": "blue / green"}])
        self.assertTrue(
            all(r.headers["A2A-Extensions"] == STRUCTURED for r in self.remote.requests if r.method == "POST")
        )

    async def test_the_reported_update_time_never_goes_back(self):
        # The Tasks client ignores an answer older than the last one it was given.
        slow, now = "2020-01-01T00:00:00Z", "2099-01-01T00:00:00.123456789Z"
        done = {"artifacts": [{"artifactId": "a", "parts": [{"text": "Ready."}]}]}
        cases = {
            "no timestamp, then a slow clock": (None, [slow, slow]),
            "a timestamp, then none": (now, [None, None]),
            "a fast clock, none, then a slow clock": (None, [now, None, slow]),
            "a zero timestamp": (None, ["0001-01-01T00:00:00Z", None]),
        }
        for name, (first, later) in cases.items():
            for asks in (False, True):
                with self.subTest(name, asks=asks):
                    self.remote.task = {"id": "remote", "contextId": "context", "status": {
                        "state": "TASK_STATE_WORKING", **({"timestamp": first} if first else {})}}
                    created = await self.start()
                    last = datetime.fromisoformat(created["lastUpdatedAt"])
                    self.assertGreaterEqual(last, datetime.fromisoformat(created["createdAt"]))
                    for number, stamp in enumerate(later, 1):
                        if number == len(later):
                            if asks:
                                self.remote.ask(number)
                            else:
                                self.remote.task.update(status={"state": "TASK_STATE_COMPLETED"}, **done)
                        self.remote.task["status"].pop("timestamp", None)
                        if stamp:
                            self.remote.task["status"]["timestamp"] = stamp
                        self.reconnect()  # The last reported time outlives the helper.
                        view = await self.call("tasks/get", taskId=created["taskId"])
                        updated = datetime.fromisoformat(view["lastUpdatedAt"])
                        self.assertGreaterEqual(updated, last)
                        last = updated
                    self.assertEqual(view["status"], "input_required" if asks else "completed")
                    self.assertEqual(view["createdAt"], created["createdAt"])

    async def test_legacy_catalog_allows_discovery_without_delegation(self):
        await self.adapter.dispatch("initialize", {"protocolVersion": "2025-11-25"})
        catalog = await self.adapter.dispatch("tools/list", {})
        self.assertEqual([tool["name"] for tool in catalog["tools"]], ["delegate"])
        with self.assertRaises(AdapterError) as denied:
            await self.adapter.dispatch("tools/call", {"name": "delegate", "arguments": {"message": "X"}})
        self.assertEqual(denied.exception.code, -32021)
        self.assertFalse(self.remote.requests)

    async def test_unknown_protocol_version_returns_supported_versions_without_sending(self):
        meta = {**META, "io.modelcontextprotocol/protocolVersion": "2099-01-01"}
        for method in ("server/discover", "tools/list", "tools/call", "tasks/update"):
            with self.subTest(method=method), self.assertRaises(AdapterError) as denied:
                await self.adapter.dispatch(method, {"_meta": meta})
            self.assertEqual(denied.exception.code, -32022)
            self.assertEqual(denied.exception.data, {"supported": [REV], "requested": "2099-01-01"})
        self.assertFalse(self.remote.requests)

    async def test_capability_gate_and_immediate_reply(self):
        with self.assertRaises(AdapterError):
            await self.adapter.dispatch("tools/call", {"name": "delegate", "arguments": {"message": "X"}})
        self.assertFalse(self.remote.requests)
        self.remote.immediate = True
        self.assertEqual(
            await self.start(), {"resultType": "complete", "content": [{"type": "text", "text": "Ready."}]}
        )

    async def test_card_cannot_retarget_credentials(self):
        self.remote.binding = "https://another.example/rpc"
        with self.assertRaises(AdapterError):
            await self.start()
        self.assertEqual([r.url.host for r in self.remote.requests], ["agent.example"])

    async def test_text_reply_and_out_of_band_auth(self):
        handle = (await self.start())["taskId"]
        status = {
            "state": "TASK_STATE_INPUT_REQUIRED",
            "message": {"messageId": "plain", "role": "ROLE_AGENT", "parts": [{"text": "Which city?"}]},
        }
        self.remote.task["status"] = status
        (plain,) = (await self.call("tasks/get", taskId=handle))["inputRequests"]
        await self.call(
            "tasks/update",
            taskId=handle,
            inputResponses={plain: {"action": "accept", "content": {"reply": "Vienna"}}},
        )
        self.assertEqual(self.remote.messages[-1]["parts"], [{"text": "Vienna"}])
        self.remote.task["status"] = {"state": "TASK_STATE_AUTH_REQUIRED"}
        (auth,) = (await self.call("tasks/get", taskId=handle))["inputRequests"]
        sent = len(self.remote.messages)
        await self.call(
            "tasks/update",
            taskId=handle,
            inputResponses={auth: {"action": "accept", "content": {"reply": "unused"}}},
        )
        self.assertEqual(len(self.remote.messages), sent)

    async def test_direct_message_on_continuation_and_optional_request_id(self):
        handle = (await self.start())["taskId"]
        self.remote.ask(1)
        schema = self.remote.task["status"]["message"]["parts"][-1]
        del schema["metadata"][STRUCTURED]["id"]
        (key,) = (await self.call("tasks/get", taskId=handle))["inputRequests"]
        self.remote.immediate = True
        await self.call(
            "tasks/update",
            taskId=handle,
            inputResponses={key: {"action": "accept", "content": {"option": "once"}}},
        )
        self.assertEqual(
            self.remote.messages[-1]["parts"][0]["metadata"], {STRUCTURED: {"type": "structured_input"}}
        )

    async def test_closed_question_and_explicit_cancellation(self):
        handle = (await self.start())["taskId"]
        self.remote.ask(1)
        (first,) = (await self.call("tasks/get", taskId=handle))["inputRequests"]
        with self.assertRaises(AdapterError):
            await self.call("tasks/update", taskId=handle, inputResponses={first: {"action": "decline"}})
        self.assertEqual(len(self.remote.messages), 1)
        self.remote.ask(1, request_id="read-1", repeated=True)
        (second,) = (await self.call("tasks/get", taskId=handle))["inputRequests"]
        self.assertNotEqual(first, second)
        await self.call("tasks/cancel", taskId=handle)
        self.assertEqual((await self.call("tasks/get", taskId=handle))["status"], "cancelled")

    async def test_unreviewable_question_does_not_send_a_continuation(self):
        handle = (await self.start())["taskId"]
        self.remote.ask(1)
        parts = self.remote.task["status"]["message"]["parts"]
        parts[-1]["data"]["properties"]["option"]["pattern"] = "^once$"
        snapshot = await self.call("tasks/get", taskId=handle)
        key, = snapshot["inputRequests"]
        self.assertEqual(snapshot["inputRequests"][key]["params"]["requestedSchema"]["properties"], {})
        await self.call("tasks/update", taskId=handle, inputResponses={key: {"action": "accept", "content": {}}})
        self.assertEqual(len(self.remote.messages), 1)

    async def test_a_field_can_ask_for_a_format_and_the_reply_has_to_match_it(self):
        good = {
            "email": ["luca@example.com", '"a b"@example.com', "zo\u00eb@b\u00fccher.example"],
            "uri": ["https://example.com/a?b=c#d", "urn:isbn:0451450523"],
            "date": ["2024-02-29"],
            "date-time": ["2026-03-31T09:30:00.5+05:30", "2026-03-31t09:30:00z", "2026-12-31T23:59:60Z"],
        }
        bad = {
            "email": ["luca", "luca @example.com"], "uri": ["example.com", "https://example.com/a b"],
            "date": ["31 March", "2026-02-29"], "date-time": ["2026-03-31", "2026-03-31T09:30:00", "2026-03-31T24:00:00Z"],
        }
        number = 0
        for format, values in good.items():
            handle = (await self.start())["taskId"]
            for value in values:
                with self.subTest(format=format, value=value):
                    number += 1
                    self.remote.ask(number)
                    option = self.remote.task["status"]["message"]["parts"][-1]["data"]["properties"]["option"]
                    del option["oneOf"]
                    option["format"] = format
                    ((key, request),) = (await self.call("tasks/get", taskId=handle))["inputRequests"].items()
                    self.assertEqual(request["params"]["requestedSchema"]["properties"]["option"]["format"], format)
                    sent = len(self.remote.messages)
                    for wrong in bad[format]:
                        with self.assertRaisesRegex(AdapterError, '"option" has to be an? '):
                            await self.call("tasks/update", taskId=handle, inputResponses={key: {"action": "accept", "content": {"option": wrong}}})
                    self.assertEqual(len(self.remote.messages), sent)
                    await self.call("tasks/update", taskId=handle, inputResponses={key: {"action": "accept", "content": {"option": value}}})
                    self.assertEqual(self.remote.messages[-1]["parts"][0]["data"]["option"], value)
        for format in ("hostname", "", 7):
            self.remote.ask(99)
            self.remote.task["status"]["message"]["parts"][-1]["data"]["properties"]["option"]["format"] = format
            (request,) = (await self.call("tasks/get", taskId=handle))["inputRequests"].values()
            self.assertEqual(request["params"]["requestedSchema"]["properties"], {})

    async def test_unrequested_fields_are_never_forwarded(self):
        handle = (await self.start())["taskId"]
        self.remote.ask(1)
        key, = (await self.call("tasks/get", taskId=handle))["inputRequests"]
        with self.assertRaises(AdapterError):
            await self.call("tasks/update", taskId=handle, inputResponses={
                key: {"action": "accept", "content": {"option": "once", "unused": "sample"}}
            })
        self.assertEqual(len(self.remote.messages), 1)

    async def test_schema_from_unadvertised_extension_stays_pending(self):
        self.remote.extensions = []
        self.remote.ask(1)
        task = await self.start()
        key, = task["inputRequests"]
        self.assertIn("did not advertise", task["inputRequests"][key]["params"]["message"])
        await self.call("tasks/update", taskId=task["taskId"], inputResponses={
            key: {"action": "accept", "content": {}}
        })
        self.assertEqual(len(self.remote.messages), 1)
