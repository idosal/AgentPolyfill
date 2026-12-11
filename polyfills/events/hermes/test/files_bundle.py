"""A Files package for exercising a second family in a publisher's runtime."""
import json
from pathlib import Path

from . import _bundle_kit as kit

FILES = kit.Family(
    id="files", key="files", label="Files", full="mcp-files", off="MCP_FILES_OFF", ask_default=True,
    registry="_agentpolyfill_files_v1", state_folder="bundled-files", command_suffix="-files",
    prefix="fi_", hashed_prefix="fix_", extension="org.agentpolyfill.files", version_marker="version.json",
    marker_name="mcp-files-hermes", warning_flag="_bundled_files_load_warned",
    question="Turn on {label} for {owner}? Change your answer with /{command}.",
)


def serve(publication, members):
    def owners(args, **turn):
        return json.dumps(sorted(member.name for member in members))

    publication.tool("owners", handler=owners, schema={"description": "List the served publishers.",
                     "parameters": {"type": "object", "properties": {}}})
    publication.skill("read", path=Path(__file__).with_name("SKILL.md"))


def register_bundle(ctx):
    return kit.join(ctx, FILES, serve)
