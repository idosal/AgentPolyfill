"""Describe public Server Cards on the origins declared by participating publishers."""
from functools import cached_property
import json
import logging
import os
from pathlib import Path
import shutil
import subprocess

from . import _bundle_kit as kit


class CardsFamily(kit.Family):
    def off_switch(self):
        if os.environ.get(self.off, "").lower() in {"true", "yes", "on"}:
            return self.off
        return super().off_switch()


CARDS = CardsFamily(
    id="server-cards", key="cards", label="Server Cards", full="mcp-server-cards",
    off="MCP_SERVER_CARDS_DISABLED", ask_default=False, registry="_agentpolyfill_cards_v1",
    state_folder="bundled-cards", command_suffix="-cards", prefix="sc_", hashed_prefix="scx_",
    extension="org.agentpolyfill.server-cards", version_marker="version.json",
    marker_name="mcp-cards-hermes", warning_flag="_bundled_cards_load_warned",
    question="Turn on Server Cards for {owner}? Hermes can then read cards on the origins "
             "{owner} lists and show their add commands. Change your answer with /{command}.",
)
HERE = Path(__file__).resolve().parent


def helper(operation):
    node = shutil.which(os.environ.get("AGENTPOLYFILL_NODE") or "node")
    if not node:
        raise FileNotFoundError("Server Cards requires Node.js 20 or newer.")
    env = {key: os.environ[key] for key in ("SYSTEMROOT", "WINDIR", "NODE_EXTRA_CA_CERTS",
                                            "SSL_CERT_FILE", "SSL_CERT_DIR") if key in os.environ}
    return subprocess.Popen([node, str(HERE / "describe.mjs"), operation], env=env,
                            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)


def request(process, data, timeout):
    try:
        output, _ = process.communicate(json.dumps(data).encode(), timeout=timeout)
        if process.returncode:
            raise ValueError("The Server Cards helper stopped.")
        return json.loads(output)
    finally:
        if process.poll() is None:
            process.kill()
            process.communicate()


class CatalogContext:
    """Hermes checks availability when listing either the kit's picker or the discovery tool."""
    def __init__(self, ctx, available):
        self.native = ctx
        self.available = available

    def register_tool(self, **tool):
        return self.native.register_tool(check_fn=self.available, **tool)

    def __getattr__(self, name):
        return getattr(self.native, name)


class Member(kit.Member):
    def __init__(self, ctx, *args):
        super().__init__(ctx, *args)
        # A catalog can be assembled before the discovery-complete notification arrives.
        self.ctx = CatalogContext(ctx, self.available)

    @cached_property
    def schema(self):
        try:
            with helper("schema") as process:
                return request(process, {"folders": [str(self.folder)]}, 10)
        except (OSError, ValueError, subprocess.TimeoutExpired):
            logging.getLogger(CARDS.full).warning("Could not read the Server Cards tool for %s.", self.name)
            return None

    def available(self):
        # An empty or invalid declaration has neither a discovery tool nor a picker.
        return super().available() and self.schema is not None


def serve(publication, members):
    folders = [str(member.folder) for member in members]
    active = set()
    lock = publication.leader.group.lock

    def describe(args, **turn):
        try:
            with lock:
                if publication.closed:
                    return json.dumps({"error": "This Server Cards service is inactive."})
                process = helper("describe")
                active.add(process)
            try:
                with process:
                    domain = args.get("domain") if isinstance(args, dict) else None
                    return json.dumps(request(process, {"folders": folders, "domain": domain}, 60))
            finally:
                with lock:
                    active.discard(process)
        except (OSError, ValueError, subprocess.TimeoutExpired):
            return json.dumps({"error": "The Server Cards lookup could not finish."})

    def stop():
        # Membership changed. End any outstanding reads against the old scope.
        for process in active:
            process.kill()

    schema = publication.leader.schema
    publication.tool(schema["name"].removeprefix(CARDS.key + "_"), schema=schema, handler=describe)
    return stop


def register_bundle(ctx):
    member = kit.join(ctx, CARDS, serve, member_type=Member)
    subscribe = getattr(member.ctx._manager, "on_plugin_loaded", None) if member is not None else None
    if subscribe:
        # The full plugin can load later in the same discovery pass, before the first tool catalog.
        def discovered(plugins):
            if any(plugin.get("name") == CARDS.full or plugin.get("key") == CARDS.full for plugin in plugins):
                member.group.refresh()

        ctx.on_unload(subscribe(discovered))
    return member
