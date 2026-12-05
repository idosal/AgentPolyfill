import os
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from queue import Queue
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _helper
import _servers


class Transport(unittest.TestCase):
    def helper(self, source):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        script = root / "child.py"
        script.write_text(source)
        threads = []
        spawn = _helper.spawn
        def capture(fn, *args, **kw):
            thread = spawn(fn, *args, **kw)
            threads.append(thread)
            return thread
        with patch.object(_helper, "spawn", capture):
            h = _helper.Helper(script, node=sys.executable, env=os.environ.copy(), on_request=lambda *_: None)
        def cleanup():
            h.proc.kill()
            h.proc.wait(3)
            h.close()
        self.addCleanup(cleanup)
        return h, threads

    def test_stdout_eof_reaps_child_and_stops_idle_writer(self):
        h, threads = self.helper("import os, time\nos.close(1)\ntime.sleep(60)")
        h.proc.wait(5)
        for thread in threads:
            thread.join(2)
            self.assertFalse(thread.is_alive())

    def test_unload_while_writer_is_blocked(self):
        h, threads = self.helper("import time\ntime.sleep(60)")
        with self.assertRaises(TimeoutError):
            h.request("call", {"pad": "x" * 1024**2}, timeout=.1)
        closer = threading.Thread(target=h.close, daemon=True)
        closer.start()
        closer.join(5)
        self.assertFalse(closer.is_alive())
        self.assertIsNotNone(h.proc.poll())
        for thread in threads:
            thread.join(1)
            self.assertFalse(thread.is_alive())

    def test_close_wakes_senders_waiting_for_a_full_queue(self):
        h, _ = self.helper("import time\ntime.sleep(60)")
        with patch.object(_helper, "MAX_QUEUED", 1):
            # One write is stuck in the pipe, a second occupies the queue.
            with self.assertRaises(TimeoutError):
                h.request("call", {"pad": "x" * 1024**2}, timeout=.2)
            h._send({"method": "queued"})
            result = Queue()
            def send():
                try:
                    h.request("blocked", {}, timeout=30)
                except _helper.HelperGone:
                    result.put("closed")
            caller = threading.Thread(target=send, daemon=True)
            caller.start()
            h.close()
            self.assertEqual(result.get(timeout=2), "closed")
            caller.join(1)
            self.assertFalse(caller.is_alive())

    def test_oversized_frame_is_rejected_before_queueing(self):
        h, _ = self.helper("import sys\nfor line in sys.stdin: pass")
        with self.assertRaisesRegex(ValueError, "too large|too long"):
            h.request("call", {"text": "\u2603" * 750000}, timeout=.3)

    def test_oversized_stdout_without_newline_refuses_pending_request(self):
        h, _ = self.helper(f"import sys, time\nsys.stdin.readline()\n"
                           f"sys.stdout.buffer.write(b'x' * {_helper.MAX_LINE + 1})\n"
                           "sys.stdout.flush()\ntime.sleep(60)")
        with self.assertRaisesRegex(_helper.HelperGone, "4 MiB"):
            h.request("call", {}, timeout=3)
        h.proc.wait(3)

    def test_stdout_at_frame_limit_accepts_newline(self):
        h, _ = self.helper("import sys\nsys.stdin.readline()\n"
                           "reply = b'{\"id\":1,\"result\":true}'\n"
                           f"sys.stdout.buffer.write(reply.ljust({_helper.MAX_LINE}) + b'\\n')")
        self.assertIs(h.request("call", {}, timeout=3), True)


class Validation(unittest.TestCase):
    def test_numeric_flags(self):
        for flags in ({"enabled": 0}, {"disabled": 1}, {"enabled": True, "disabled": 1.0}):
            with self.subTest(flags=flags):
                out, skipped = _servers.read_servers("p", ["s"], servers={"s": {"url": "https://example.org", **flags}})
                self.assertEqual(out, {})
                self.assertIn("switched off", skipped["s"])

    def test_unavailable_stdio_validator(self):
        with patch.dict(sys.modules, {"tools.mcp.config": None, "tools.mcp_tool_config": None}):
            out, skipped = _servers.read_servers("p", ["s"], servers={"s": {"command": "node"}})
        self.assertEqual(out, {})
        self.assertIn("validat", skipped["s"])
