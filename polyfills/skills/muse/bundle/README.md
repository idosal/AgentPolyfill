## What this is

This plugin carries a copy of Skills from [AgentPolyfill](https://github.com/idosal/AgentPolyfill).
Muse Code can list guides from the plugin’s approved MCP servers. Open a guide in Muse’s
native skill list and choose a reference number, or 0 for the guide alone. On macOS,
the reader shows the publisher and the files it wants to read. Choose **Read once**
to load them. A decline or an unavailable dialog ends the request. The directory tool
lists the approved guide’s manifest. The file tool returns the verified reference
from that read. Open the skill again to select a different file.

## What it does on this machine

Muse starts a Node process and runs short Node commands when you submit a prompt or
open a native skill. They use the Muse CLI to check installed plugins and their permissions.
The reader starts declared local servers or connects to their approved remote URLs.
Listing a guide reads its metadata. Approved file reads check the publisher’s digests.

Muse’s configuration folder holds metadata stubs under `skills/skills-copy-*`.
The last serving session removes its stubs on exit. If Muse stops a reader abruptly,
the next launcher clears its abandoned entries. The reader keeps
catalog metadata, short-lived selections and your on/off choice under
`~/.local/share/muse/plugins/data/<plugin>/mcp-skill-reference/`. Session claims
are in `~/.local/share/muse/skills-claims/`. A custom XDG data home replaces
`~/.local/share`. The reader keeps guide contents in the session.

Approved copies can share one reader. A separate copy serves only its own plugin.
Enabling the full `mcp-skill-reference` plugin gives it precedence. Muse requires
approval for each capability a plugin adds, and approval again when its version changes.
After an update, run `muse plugins approve <plugin>` and open a new session.

If the copy cannot read the workspace server settings or confirm its plugin with Muse, it offers no tools. Its prompt hook shows the reason once in a session and the server writes it to stderr. Where the organisation's Muse policy is what the copy cannot confirm, the hook stays quiet at ordinary prompts. Type `skills help` to see what to check.

## Turn it off

In Muse Code type `turn off skills for <plugin>`, then open a new session.
Use `turn on skills for <plugin>` to enable it again, or `skills help` for the
phrases for your plugins. An author can enable a one-time startup question.
In that case Skills stays off in unattended sessions.

To turn off every copy, set `"MCP_SKILLS_DISABLED": "1"` or `"MCP_SKILLS_OFF": "1"`
in `~/.local/share/muse/plugins/data/mcp-skill-reference/settings.json`.
Either setting also works for one plugin in its own Skills data folder’s
`settings.json`. Remove the setting and open a new session to restore your saved choice.

[Bundled copies guide](https://agentpolyfill.com/guide/bundled-copies)
