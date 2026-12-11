## What this is

This is Apps from AgentPolyfill. The Pi package containing this folder carries a
terminal viewer for apps returned by its own MCP servers. It starts without a
setup question by default. Pi asks before reading an app, opening its view or
letting the app take an action.

## What it does on this machine

Pi offers Apps to participating servers on their existing MCP connections. A
personal or project server with the same name keeps Pi’s ordinary behavior.
Packages can share the newest copy. The full Apps extension takes over when enabled.

For a package named alpha, type `apps_alpha_open_mcp_app` to inspect its latest
app. The agent can also offer that tool. When packages share a copy, use the
serving package’s tool. Opening a view starts a Node helper on loopback and
headless Chrome with a temporary profile. Install Chrome or set
`MCP_APPS_CLI_CHROME` to your Chromium executable. The copy includes the
renderer libraries. It does not download a browser.

Pi shows the server and external destinations before opening the view.
Messages, context updates, tool calls, links, clipboard writes and downloads
require approval. Approved downloads go to Downloads. Reviewed context and the
view’s policy and request counts go in the Pi session. Chrome’s profile is
temporary. Camera, microphone and geolocation are unavailable.

## Turn it off

Type `apps preference <package>` in Pi and choose **Not now**. Type
`apps preference` to list the package names. Choose **Turn on** to enable it again.
Pi keeps the answer in `~/.pi/agent/agentpolyfill-pi-apps-choices/<package hash>/choice`.
`PI_CODING_AGENT_DIR` replaces `~/.pi/agent`. Pi reconnects affected servers
when their negotiated Apps support changes. Set `MCP_APPS_OFF=1` before starting
Pi to disable Apps for every package.

[About bundled copies](https://agentpolyfill.com/guide/bundled-copies)
