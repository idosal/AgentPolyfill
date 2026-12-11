## ARD in this plugin

This folder lets Claude Code look up the MCP servers published at origins the plugin
author lists in `bundle.json`. It can also search up to three listed registries.
Claude Code asks before first use. Choose **Not now** to leave the copy off or
**Turn on** to enable it. The copy stays off in unattended sessions.

## What it does on this machine

At session start the copy runs `claude plugin list --json` to find other copies.
The enabled full `ard-discovery` plugin takes precedence. Enabled copies can
share their lists and expose one set of tools. Node 20 or newer runs short-lived
processes to coordinate copies, read declarations and perform lookups.

Discovery reads the chosen origin’s page, catalogs and Server Cards. A search
shows you the exact query and destinations. Only **Send search** sends those words.
The results and referrals appear as text. The copy does not follow redirects,
fetch search result links, or search a referral. A checked card can include a
`claude mcp add` command for you to run. The copy never opens your MCP server
configuration or adds a server.

Under Claude Code’s configuration directory (normally `~/.claude`), `plugins/store/`
holds the saved answer and session marker, and `plugins/ard-claims/` holds claims.
The first question reserves `.ard-discovery-asked-<plugin>/` inside the plugin’s
Claude data directory. The reader keeps no lookup history.

## Turn it off

Type `/<plugin>-ard off` at the Claude Code prompt, replacing `<plugin>` with
the owning plugin’s name. Use `/<plugin>-ard on` to enable it again, or
`/<plugin>-ard preference` to see the question again. To turn off all ARD copies,
set `ARD_DISCOVERY_DISABLED=1` in your environment and start a new session.

[Guide to bundled copies](https://agentpolyfill.com/guide/bundled-copies)
