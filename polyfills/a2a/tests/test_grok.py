import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

import httpx

from agentpolyfill_a2a.agent import Agent, AdapterError
from agentpolyfill_a2a.grok import GrokConnector, choice_field
from agentpolyfill_a2a.server import Adapter
from test_adapter import Remote, URL


class GrokTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.peer = Remote()
        http = httpx.AsyncClient(transport=httpx.MockTransport(self.peer.http))
        self.addAsyncCleanup(http.aclose)
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.adapter = Adapter(Agent(http, URL), Path(directory.name))
        self.addCleanup(self.adapter.db.close)
        self.connector = GrokConnector(self.adapter)
        await self.connector.dispatch("initialize", {})

    async def call(self, tool, **args):
        result = await self.connector.dispatch("tools/call", {"name": tool, "arguments": {"destination": URL, **args}})
        return json.loads(result["content"][0]["text"])

    async def test_fixed_destination_and_no_tasks_bypass(self):
        await self.connector.dispatch("tools/list", {})
        for method in ("tasks/update", "tasks/cancel", "server/discover"):
            with self.assertRaises(AdapterError):
                await self.connector.dispatch(method, {})
        for args in ({"destination": "https://other.example", "message": "hi"},
                     {"destination": URL, "message": "hi", "url": "https://other.example"}):
            with self.assertRaises(AdapterError):
                await self.connector.dispatch("tools/call", {"name": "delegate", "arguments": args})
        self.assertFalse(self.peer.requests)
        with self.assertRaises(AdapterError):
            await self.call("check_delegation", delegation="unknown")
        self.assertFalse(self.peer.requests)

    async def test_pending_input_and_cancellation(self):
        handle = (await self.call("delegate", message="Check swatches"))["delegation"]
        self.peer.ask(1)
        self.peer.task["status"]["state"] = "TASK_STATE_AUTH_REQUIRED"
        view = await self.call("check_delegation", delegation=handle)
        self.assertNotIn("question_id", view)
        self.assertNotIn("choices", view)
        self.assertTrue((await self.call("cancel_delegation", delegation=handle))["cancellationRequested"])
        self.assertEqual((await self.call("check_delegation", delegation=handle))["status"], "cancelled")

    async def test_exact_prompt_label_and_uncertain_reply(self):
        handle = (await self.call("delegate", message="Check swatches"))["delegation"]
        self.peer.ask(1)
        view = await self.call("check_delegation", delegation=handle)
        args = {"delegation": handle, "question_id": view["question_id"], "prompt": view["prompt"],
                "choice": view["choices"][0]}
        for changed in ({"prompt": "different action"}, {"choice": "always"}, {"question_id": "old"}):
            with self.assertRaises(AdapterError):
                await self.call("reply_to_agent", **(args | changed))
        self.assertEqual(len(self.peer.messages), 1)
        with patch.object(self.adapter.agent, "send", new=AsyncMock(side_effect=TimeoutError)) as send:
            with self.assertRaises(TimeoutError):
                await self.call("reply_to_agent", **args)
            with self.assertRaisesRegex(AdapterError, "already attempted"):
                await self.call("reply_to_agent", **args)
            self.assertEqual(send.await_count, 1)

    async def test_immediate_artifact(self):
        self.peer.immediate = True
        result = await self.connector.dispatch("tools/call", {"name": "delegate", "arguments": {
            "destination": URL, "message": "Return a swatch"}})
        self.assertEqual(set(result), {"content"})
        self.assertEqual(result["content"][0]["type"], "text")

    def test_ambiguous_or_unbounded_choices_are_withheld(self):
        for rule in ({"enum": ["one", "two"], "enumNames": ["ONCE", "once"]},
                     {"enum": ["one", "one"]}, {"enum": ["one"], "enumNames": []}, {}):
            schema = {"properties": {"label": {"type": "string", **rule}}, "required": ["label"]}
            self.assertIsNone(choice_field(schema))
