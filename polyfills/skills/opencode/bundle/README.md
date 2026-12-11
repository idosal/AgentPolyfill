## What this is

This plugin carries Skills from [AgentPolyfill](https://github.com/idosal/AgentPolyfill).
Skills adds entries from the plugin's MCP servers to OpenCode's skill list.
Each entry names its server and tells OpenCode how to request the skill.
OpenCode checks its permission rules before the copy fetches the skill's text.

## What it does on this machine

The copy runs in OpenCode. To discover skills it can start a second instance of
a local server command or connect to a remote server with its configured headers.
Only participating plugins' declared servers are included. The newest participating
copy can serve several plugins. The full Skills plugin takes over when active.

Skill entries live in OpenCode's registry. The copy keeps its setup answer in
`$XDG_DATA_HOME/opencode/mcp-skills/bundled/choices/<owner hash>/answer`
and a diagnostic log under `owners/<owner hash>/` in the same state folder.
The default for `XDG_DATA_HOME` is `~/.local/share`. OpenCode's plugin storage
keeps the server and URI of skills loaded in each session and saved load permissions
for the project. Skill text stays out of these records.

If OpenCode cannot list the plugins at startup, the copy stays off. The local terminal shows a warning, and `opencode plugin list` shows the installation status. When the project, personal configuration or an earlier plugin already defines a server name, the copy skips it. The `list_skills` answer and the local command palette’s settings for this copy give the reason. Run `opencode mcp list` to inspect the project’s servers.

## Turn it off

In a local OpenCode terminal, open the command palette and choose **Change
Skills for `<plugin>`**. Choose **Not now** to turn this copy off or **Turn on**
to enable it. The answer applies across sessions.

You can also set `"options": {"skills": {"off": true}}` on the plugin's
package entry in the `plugins` list in `opencode.json`. To disable every
bundled family in that plugin, set `"options": {"off": true}`.

To turn off Skills copies in every plugin, start OpenCode with
`MCP_SKILLS_DISABLED=1` or `MCP_SKILLS_OFF=1`. Unset the switch and restart
to use your saved choices again.

[Bundled copies guide](https://agentpolyfill.com/guide/bundled-copies)
