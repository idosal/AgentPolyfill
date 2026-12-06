## What this is

This Pi plugin carries its own copy of Skills from AgentPolyfill. It lists skills
from the MCP servers the plugin registers. Pi shows them alongside your other
skills and asks before loading one for the first time or after it changes.
You can read its SKILL.md in the dialog before you decide. Pi asks at every load
for skills whose content the server generates.

## What it does on this machine

Skills runs inside Pi. It can start a participating plugin’s local server command
or connect to its remote server to list skills and read approved content.
A configured header or environment value beginning with `!` can run a shell command.
Pi’s personal and trusted project server declarations take precedence if they
use the same name. An enabled full installation of mcp-skills takes over.

By default one copy serves the participating plugins. The newest version serves,
with ties decided by package name. Each plugin’s approvals and server history
are kept under `~/.pi/agent/mcp-skills/bundled/<plugin hash>/`.
The serving group writes short SKILL.md files in a private `skills-served-*`
folder there for Pi to discover. They contain the server’s description and
instructions for loading the skill. The folder is removed when the group stops.
Pi records the origin of a loaded skill in the session. `PI_CODING_AGENT_DIR`
replaces `~/.pi/agent`.

## Turn it off

Type `skills preference <package>` in Pi and choose **Not now**. Type
`skills preference` to see the available package names. Choose **Turn on**
to enable that plugin again. The tools change in this session. Run `/reload`
to refresh Pi’s skill list. Pi keeps the answer under
`~/.pi/agent/mcp-skills-choices/<plugin hash>/choice`.

To turn off all bundled copies, start Pi with `MCP_SKILLS_DISABLED=1 pi`
or `MCP_SKILLS_OFF=1 pi`. Unset the switch and restart Pi to enable them again.

[Bundled copies guide](https://agentpolyfill.com/guide/bundled-copies)
