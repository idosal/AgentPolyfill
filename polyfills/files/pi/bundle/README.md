## What this is

This copy can send a regular local file to a plugin tool. Its question shows the full path, size and type. Approval lets the server receive the file inline or name storage for its bytes. The model receives the outcome and any saved download paths.

This Pi plugin carries Files from [AgentPolyfill](https://github.com/idosal/AgentPolyfill).
It lets a tool on the plugin’s MCP servers return a file to your computer. Pi gets the
tool’s answer and the path where the file was saved. Nothing opens or runs the file.

## What it does on this machine

Files runs inside Pi. Listing or using a server opens a connection to it. A local
server starts as another process with Pi’s environment. A remote server receives
requests at the address the plugin declared. Files leaves servers that require a
Pi sign-in or a shell command for a setting alone.

Pi asks before each call that can save files. The dialog shows the server, tool,
arguments, destination and download limits. Choose **Do not call it** to decline.
If you approve, Files calls the tool once and downloads the files it returns.
A download can contact the server’s own address or a public address it supplies.
You can restrict other addresses with `MCP_FILES_ORIGINS`.

The declaring plugin’s log and downloads are under
`~/.pi/agent/mcp-files-pi/bundled/<plugin hash>/`. Each transfer gets a new
directory under `downloads/`. The hash identifies the package and its location.
`PI_CODING_AGENT_DIR` replaces `~/.pi/agent`.

Plugins carrying Files normally share three tools. The newest enabled copy
serves the participating plugins. A plugin can keep its own tools or ask once
before it joins. Installing the full Files extension makes the copies stand down.

## Turn it off

Type `files preference <package>` in Pi and choose **Not now**. Type
`files preference` to list package names. Choose **Turn on** to enable a plugin
again. Pi saves the answer in `~/.pi/agent/mcp-files-pi-choices/<plugin hash>/choice`.

Start Pi with `MCP_FILES_OFF=1 pi` to turn Files off everywhere. Unset
`MCP_FILES_OFF` and restart Pi to use your saved choices again.

[Guide to bundled copies](https://agentpolyfill.com/guide/bundled-copies)
