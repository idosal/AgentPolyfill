"""Names shared by the installed Files plugin and its bundled copies."""
from . import _bundle_kit as kit


class FilesFamily(kit.Family):
    def command(self, owner):
        # Hermes reserves the full plugin's command. Double hyphens cannot occur in an owner name.
        return "mcp--files" if owner == "mcp" else super().command(owner)


FILES = FilesFamily(
    id="files", key="files", label="Files", full="mcp-files", off="MCP_FILES_OFF", ask_default=False,
    registry="_agentpolyfill_files_v1", state_folder="bundled-files", command_suffix="-files",
    prefix="fi_", hashed_prefix="fix_", extension="org.agentpolyfill.files", version_marker="version.json",
    marker_name="mcp-files-hermes", warning_flag="_bundled_files_load_warned",
    question=("Turn on Files for {owner}? You can then call its servers and approve each file transfer in Hermes. "
              "Change your answer with /{command}."),
)
