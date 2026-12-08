## Files in this plugin

This copy can send a regular local file to a plugin tool. Its question shows the full path, size and type. Approval lets the server receive the file inline or name storage for its bytes. The model receives the outcome and any saved download paths.

This folder contains Files from AgentPolyfill, an independent open-source
project. It lets Copilot save a file returned by one of this plugin’s MCP
tools. Copilot receives the result and the saved path. The file stays on
your computer.

## What runs on your computer

In experimental mode Copilot can ask to launch two extensions for this plugin.
One checks the plugins in the session. The other provides three Files tools.
The first exits when its check is done, and Copilot CLI 1.0.121 then lists it
as `failed`. Files is working while the second is running.
Copies start by default. A plugin can ask first, with “Not now” and “Turn on”
as the choices. One copy can serve several plugins that carry Files. An
enabled installation of the full mcp-files plugin takes over.

Copilot uses `files-start` to pass the installed plugin list to the copy. On macOS and Linux,
the copy sets this directory to `0700` if you own it and other users can only read or
traverse it. On macOS it must also have no access control list. If it cannot verify the
directory, the copy stays off and gives the reason in the session and on stderr. Running
`node choice.mjs on` in the installed copy also shows the directory problem.

When you use a Files tool, the copy connects to the participating plugins’
declared MCP servers. For a local server it starts a separate server process.
Copilot applies its ordinary tool permissions. Before a transfer, you see
the server, tool, arguments, download limits and destination. Choose
“Call it and save its files” on the last page to proceed. Without someone
to answer, the transfer stays off. The copy downloads from addresses the
server returns, subject to the Files origin and size limits.

Under Copilot’s home (normally ~/.copilot, or COPILOT_HOME), each declaring
plugin has a directory in bundled-files/ for its log and downloads/. Files
are kept until you delete them. The folders files-choices/ and files-notices/
hold answers and notices. The extensions coordinate through files-start/,
files-locks/, files-claims/ and files-mounts/. On Windows the copy uses
PowerShell to check permissions. File transfers have been confirmed in a
Copilot CLI 1.0.121 session on macOS. Operation on Windows is unconfirmed.

## Turn it off

From this folder run `node choice.mjs off` for this plugin. Run
`node choice.mjs on` to enable it or `node choice.mjs reset` to restore its
default. The command needs Node 22.13 or newer with SQLite and briefly
starts Copilot to check its installed plugins. If you opened the plugin with
`--plugin-dir`, keep that Copilot session open while running the command.
Restart each open Copilot session after changing an answer.

To turn Files off for all plugins, set `MCP_FILES_OFF=1` in the environment
that starts Copilot and restart it. Unset it and restart to enable Files again.

[Guide to bundled copies](https://agentpolyfill.com/guide/bundled-copies)
