# Skills in this plugin

This plugin carries a copy of Skills from AgentPolyfill. Its MCP servers can offer
skills in Codex. The listing shows the publisher's description. Loading a skill
opens a separate Codex approval the first time and again if the skill changes.
A skill with generated content needs approval on every load.

## What it does on this machine

Codex starts a Node helper. It runs `codex plugin list` and `codex mcp list` and
reads your Codex configuration to check which plugin declarations are effective.
It starts a second process for each eligible local server and connects to each
eligible HTTP server using its declared credentials. Other plugins carrying Skills
can share this helper. Discovery starts automatically unless the publisher chose to
ask first. With the full `mcp-skills` plugin enabled, the copy stands down.

For a publisher without tools, the plugin may also run `stdio.mjs` between
Codex and that publisher. It returns an empty list if the server advertises
no tools and rejects the startup tool listing as an unknown method. Each
connection has its own relay. It does not add tools or grant permissions.

In your Codex home (`~/.codex`, or `CODEX_HOME`), `skills-claims/` records which
helper serves a plugin or writes its skill listings. The helper may run `ps` on
macOS or PowerShell on Windows to identify a previous writer. Your choice lives
in `bundled-skills/<plugin>@<marketplace>/choice`. Folders named `group-…` under
`bundled-skills/` hold server history and approvals for the participating publishers.

The writer adds short SKILL.md files under `~/.agents/skills/bundled-skills-…/`
so Codex can list the skills. Each file explains how to ask the serving plugin to
load that skill. Skill bodies and supporting files stay off disk. The writer
removes its marked folder when it stands down.

## Turn it off

In a terminal in this installed folder, run `node ./helper.js --choice off` and
start a new Codex session. Use `--choice on` to enable it again or `--choice reset`
to restore this plugin's default. If you use a custom `CODEX_HOME`, use the same
one in your terminal. The command works while the owning plugin is enabled,
the full Skills plugin is disabled and the global switches are unset.

To turn off every Skills copy, quit Codex, set `MCP_SKILLS_DISABLED=1` or
`MCP_SKILLS_OFF=1` in its environment, and restart it. Unset both variables
and restart Codex to restore the per-plugin choices.

[Guide to bundled copies](https://agentpolyfill.com/guide/bundled-copies)
