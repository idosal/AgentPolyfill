"""Capture native simulator footage to the test's private temporary directory."""
import json
import os
import tempfile
from pathlib import Path
import shutil
import signal
import subprocess
import time
from contextlib import contextmanager


@contextmanager
def recording(enabled, udid, work):
    if not enabled:
        yield
        return
    probe = shutil.which("ffprobe")
    if not probe:
        raise RuntimeError("Install FFmpeg to verify simulator recordings")
    video = work / "screen.mp4"
    if folder := os.environ.get("MCP_TEST_RECORD_DIR"):
        video = Path(tempfile.mkdtemp(prefix="receiver-film-",dir=folder)) / "screen.mp4"
        (work/"screen.mp4").symlink_to(video)
    start = time.time()
    with subprocess.Popen(["xcrun", "simctl", "io", udid, "recordVideo", "--codec=h264",
                           str(video)], stderr=subprocess.PIPE, text=True) as process:
        try:
            for line in process.stderr:
                if "Recording" in line:
                    break
            else:
                raise RuntimeError("Simulator did not start recording")
            (work / "recording.json").write_text(json.dumps({"started":start, "ready":time.time()}))
            yield
        finally:
            if process.poll() is None:
                process.send_signal(signal.SIGINT)
                try:
                    process.wait(timeout=45)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait()
    # simctl can print "Wrote video" even when the filesystem filled before it
    # finalized the movie. A recording run must deliver a playable artifact.
    seconds = subprocess.check_output([probe, "-v", "error", "-show_entries", "format=duration",
                                       "-of", "default=nw=1:nk=1", str(video)], text=True)
    if float(seconds) <= 0:
        raise RuntimeError("Simulator recording is empty")
