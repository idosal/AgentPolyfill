"""Author-scoped ARD tools for the Hermes plugins that have enabled their copy."""
from functools import cached_property, partial
import hashlib
import json
import logging
import os
from pathlib import Path
import shutil
import subprocess

from . import _bundle_kit as kit


class ArdFamily(kit.Family):
    def off_switch(self):
        if os.environ.get(self.off, "").lower() in {"true", "yes", "on"}:
            return self.off
        return super().off_switch()


ARD = ArdFamily(
    id="ard", key="ard", label="ARD", full="ard-discovery", off="ARD_DISCOVERY_DISABLED",
    ask_default=True, registry="_agentpolyfill_ard_v1", state_folder="bundled-ard",
    command_suffix="-ard", prefix="ard_", hashed_prefix="ardx_", extension="org.agentpolyfill.ard",
    version_marker="version.json", marker_name="mcp-ard-hermes", warning_flag="_bundled_ard_load_warned",
    question="Turn on ARD for {owner}? Hermes can look up MCP servers on the origins this plugin lists. "
             "Each search asks before sending your words to the listed registries. Change your answer with /{command}.",
)
HERE = Path(__file__).resolve().parent


def helper(operation):
    node = shutil.which(os.environ.get("AGENTPOLYFILL_NODE") or "node")
    if not node:
        raise FileNotFoundError("ARD requires Node.js 20 or newer.")
    env = {key: os.environ[key] for key in ("SYSTEMROOT", "WINDIR", "NODE_EXTRA_CA_CERTS",
                                            "SSL_CERT_FILE", "SSL_CERT_DIR") if key in os.environ}
    return subprocess.Popen([node, str(HERE / "ard.mjs"), operation], stdin=subprocess.PIPE,
                            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, env=env)


def request(process, data, timeout):
    try:
        output, _ = process.communicate(json.dumps(data).encode(), timeout=timeout)
        if process.returncode:
            raise ValueError("The ARD helper stopped.")
        return json.loads(output)
    finally:
        if process.poll() is None:
            process.kill()
            process.communicate()


class CatalogContext:
    def __init__(self, ctx, available):
        self.native, self.available = ctx, available

    def register_tool(self, **tool):
        # Hermes can build a catalog before it reports the full plugin's load.
        return self.native.register_tool(check_fn=self.available, **tool)

    def __getattr__(self, name):
        return getattr(self.native, name)


class Member(kit.Member):
    def __init__(self, ctx, *args):
        super().__init__(ctx, *args)
        self.ask = True
        self.ctx = CatalogContext(ctx, self.available)

    @cached_property
    def schemas(self):
        try:
            with helper("schemas") as process:
                return request(process, {"folders": [str(self.folder)]}, 10)
        except (OSError, ValueError, subprocess.TimeoutExpired):
            logging.getLogger(ARD.full).warning("Could not read the ARD declarations for %s.", self.name)
            return []

    def available(self):
        return super().available() and bool(self.schemas)


def approve_search(name, owners, plan):
    # Use the same Hermes gate as an approve directive, in the calling tool's session.
    from tools.approval import request_tool_approval
    material = json.dumps([owners, plan["query"], plan["endpoints"]], separators=(",", ":"))
    key = name + ":" + hashlib.sha256(material.encode()).hexdigest()
    decision = request_tool_approval(name, plan["question"], rule_key=key)
    return isinstance(decision, dict) and decision.get("approved") is True


def serve(publication, members):
    leader = publication.leader
    owners = sorted(members, key=lambda m: m.name)
    folders = [str(m.folder) for m in owners]
    active = set()
    lock = leader.group.lock

    def invoke(operation, args, turn, approved=None):
        with lock:
            # Approval can outlive a publication, its saved consent or its interactive turn.
            if publication.closed or not all(m.available() and m.answer() is True and m.active_turn(turn) for m in owners):
                raise ValueError("This ARD service is inactive.")
            process = helper(operation)
            active.add(process)
        try:
            with process:
                return request(process, {"folders": folders, "args": args, "approved": approved}, 90)
        finally:
            with lock:
                active.discard(process)

    def call(tool, args, **turn):
        try:
            plan = None
            if tool == "ard_copy_search":
                if not kit.session_key(turn):
                    return json.dumps({"error": "No calling session is available. Nothing was sent."})
                plan = invoke("prepare", args, turn)
                if "refuse" in plan:
                    return json.dumps({"error": plan["refuse"]})
                if not approve_search(leader.prefix + "copy_search", [m.name for m in owners], plan):
                    return json.dumps({"error": "This search needs approval. Nothing was sent."})
            return json.dumps(invoke(tool, args, turn, plan), ensure_ascii=False)
        except (ImportError, OSError, RuntimeError, ValueError, subprocess.TimeoutExpired):
            return json.dumps({"error": "The ARD request could not finish."})

    def close():
        for process in active:
            process.kill()

    schemas = {schema["name"]: schema for member in owners for schema in member.schemas}
    for name, schema in schemas.items():
        publication.tool(name.removeprefix("ard_"), schema=schema, handler=partial(call, name))
    return close


def register_bundle(ctx):
    member = kit.join(ctx, ARD, serve, member_type=Member)
    if member is not None:
        subscribe = getattr(ctx._manager, "on_plugin_loaded", None)
        if subscribe:
            def discovered(plugins):
                if any(ARD.full in (plugin.get("name"), plugin.get("key")) for plugin in plugins):
                    member.group.refresh()
            ctx.on_unload(subscribe(discovered))
    return member
