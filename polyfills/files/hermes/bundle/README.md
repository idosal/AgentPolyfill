# Files in this Hermes plugin

This copy can send a regular local file to a plugin tool. Its question shows the full path, size and type. Approval lets the server receive the file inline or name storage for its bytes. The model receives the outcome and any saved download paths.

The plugin that contains this folder includes Files from AgentPolyfill. Its
Files command lists the plugin's MCP servers, describes their tools, and lets
you call a tool and save the files it returns.

For a plugin named `weather`, type `/weather-files servers` to list servers,
`/weather-files describe SERVER TOOL` to see a tool's arguments, or
`/weather-files call SERVER TOOL {"key":"value"}` to use it. Hermes shows the
arguments and download limits in its chooser before each call. Read each part
and choose **Call it and save its files** on the final part to proceed.

Files starts a Node helper for the session when you use the command. It can
start the plugin's declared local servers, connect to its declared remote
servers, and fetch files returned by an approved call under the Files origin
and size limits. Copies that allow combining share one command. If another
plugin provides it, your plugin's command tells you which one to use.

The helper writes a log under `$HERMES_HOME/bundled-files/weather/` for that
plugin's calls and saves files in its `downloads/` folder. The
profile normally lives in `~/.hermes`. Hermes may keep command arguments in chat history.

## Turn it off

Type `/weather-files` with no arguments in a local session that can show
approval prompts, such as `hermes --tui`. Choose **Not now** to turn Files off
for this plugin or **Turn on** to enable it again. Hermes saves the answer in
the plugin's state under `$HERMES_HOME/plugin-data/`. If the publisher enables
the one-time question, the same directory holds a `files-picker-offered` marker.
Use your plugin's name in place of `weather`. A plugin named `mcp` uses
`/mcp--files` because `/mcp-files` belongs to the full Files plugin. How Desktop displays
the bundled command's questions has not been checked in a live session.

To turn Files off for every plugin, run `export MCP_FILES_OFF=1` and restart
Hermes from that shell. Run `unset MCP_FILES_OFF` and restart to restore your
choices. When the full `mcp-files` plugin is enabled, it handles Files.

[Guide to bundled copies](https://agentpolyfill.com/guide/bundled-copies)
