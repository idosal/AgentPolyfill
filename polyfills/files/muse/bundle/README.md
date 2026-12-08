## Files in this plugin

This copy can send a regular local file to a plugin tool. Its question shows the full path, size and type. Approval lets the server receive the file inline or name storage for its bytes. The model receives the outcome and any saved download paths.

The plugin that contains this folder carries its own copy of Files from AgentPolyfill.
Muse Code can list its servers’ file tools, describe them, and save the files they return.
When several plugins carry Files, one approved copy can serve their servers together.
Installing and enabling the full `mcp-files` plugin gives it precedence.

## What happens on this machine

Muse starts a Node process for the Files server and short Node commands when you submit
a prompt or a tool returns. They need Node 22.13 or later with SQLite. They call Muse
to check installed plugins, approvals and the session. Files connects to the participating
plugins’ approved servers. It starts a separate process for each local server it uses.

Files normally starts without a setup question. Muse reviews the server and both hooks
as separate capabilities. Each additional capability adds an approval, and changing its
command in an update requires approval again.

Before a transfer, you see the server, tool, arguments, permitted download locations,
size limit and destination. Type the displayed phrase, such as
`save plugin:acme:shop export_orders 4821936`, to allow that call once.
Files contacts the server and the download addresses permitted by the question.
It saves the files on your computer and returns their paths. File contents stay out of the conversation.
The bundled confirmation display has yet to be verified in an interactive Muse terminal.

Each declaring plugin keeps its own confirmations, permits, session locks, log and
`downloads/` under `~/.local/share/muse/plugins/data/<plugin>/mcp-files/`.
Its Files settings can change the download directory. Copies coordinate in
`~/.local/share/muse/files-claims/`. If set, `$XDG_DATA_HOME` replaces `~/.local/share`.

If the copy cannot read the workspace server settings or confirm its plugin with Muse, it offers no tools. Its prompt hook shows the reason once in a session and the server writes it to stderr. Where the organisation's Muse policy is what the copy cannot confirm, the hook stays quiet at ordinary prompts. Type `files help` to see what to check.

## Turn it off

In Muse Code, type `turn off files for <plugin>` or `turn on files for <plugin>`,
using the plugin ID, then open a new session. Type `files help` to see the IDs and phrases.
A plugin can ask first. The terminal shows the phrases to decline or turn it on.

Set `"MCP_FILES_OFF": "1"` in the declaring plugin’s `mcp-files/settings.json` to
disable that copy, or in `~/.local/share/muse/plugins/data/mcp-files/settings.json`
to disable Files for every plugin. Remove the key and open a new session to enable it again.

[Guide to bundled copies](https://agentpolyfill.com/guide/bundled-copies)
