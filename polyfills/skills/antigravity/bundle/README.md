# Skills in this plugin

This plugin carries a copy of [AgentPolyfill](https://github.com/idosal/AgentPolyfill) for MCP Skills. Antigravity can list skills served by the plugin's MCP servers. Before loading a new or changed skill, it asks for approval. A skill with no published file digests asks every time.

## What runs on this machine

Antigravity starts a Node.js process for the copy and runs its hooks when a session starts, before a tool or model call, and when a turn stops. The copy checks installed plugins with `agy plugin list --json`. It needs Node.js 20 or newer on Antigravity's PATH.

When you use the tools, the copy connects to participating plugins' declared servers. For a local server it starts another process. To prepare a load approval, the hook connects separately to read the skill's metadata. The copy fetches the skill's text after approval and checks published file digests. A personal server or a plugin without a Skills copy is outside this discovery.

Plugins carrying Skills can share one set of tools. The newest eligible copy serves the group. The full enabled Skills plugin takes over when installed.

Under `~/.gemini/agentpolyfill/mcp-skills/bundles/`, the copy keeps choices, claims and temporary tickets. In `owners/<plugin>/` it keeps approvals, skill metadata, server history and the labels of servers a conversation has loaded from. It writes short placeholder skills directly under `~/.gemini/config/skills/skills-copy-*/`. These contain the publisher's description and instructions for loading the skill. Skill file contents stay out of these folders.

## Turn it off

Run this command using the installed plugin's name. If the copy was moved, use the path to the `server.mjs` beside this README.

```sh
node "$HOME/.gemini/config/plugins/<plugin>/lib/skills/server.mjs" --choice off
```

Use `--choice on` to turn it back on or `--choice reset` to restore the plugin's default. Reopen the conversation. Restart Antigravity if another plugin needs to take over. Turning Skills off for one plugin also excludes its servers from a shared copy.

By default the copy starts without a setup question. If the publisher requires one, the interactive CLI can offer an approval card. The App's session-start hook supplies the choice commands. Display of that notice in the App is unconfirmed. An unattended CLI cannot enable a copy that requires a question. The IDE has no plugin approval hooks.

To turn off all Skills copies, set `"MCP_SKILLS_DISABLED": "1"` or `"MCP_SKILLS_OFF": "1"` in `~/.gemini/agentpolyfill/mcp-skills/settings.json`, keeping other settings, and restart Antigravity.

[Bundled copies guide](https://agentpolyfill.com/guide/bundled-copies)
