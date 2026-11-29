---
name: connect-discord
description: Pair the current agent project with the user's own Discord bot, check its Activity deployment, or open an existing gateway integration.
disable-model-invocation: true
---

Invoke the packaged connect.mjs two directories above this file with the current host (codex, claude-code, pi) and --status. Display only its status and next missing step. Use the user's trusted project directory. Run all steps on the agent machine, including when the user is on a phone or connecting remotely.

If this bot already answers messages, handle its existing gateway first. Hermes reuses its own Discord integration. A discord.js integration can reuse its connected client and the original turn's completed MCP tool results via gateway.mjs. If its connector has no such interface, explain that it needs an adapter. Do not start a competing gateway. Do not search for, read, or display existing secrets.

For a new personal gateway, offer the credential source already available. Claude Code's optional native plugin configuration accepts a masked bot token and project directory. For a service-managed secret use --env when AGENTPOLYFILL_DISCORD_BOT_TOKEN is configured for both the agent and setup process. For a new credential on macOS or Linux, run --secure with the absolute project; the plugin requests the secret privately on the agent machine. When running from an agent, invoke this command without an interactive TTY so a local secure dialog can open. If headless, give the user the installed command for a real terminal or service manager. The fallback accepts an existing owner-only token file path. Never ask for a token in chat, pass a literal as a command argument, or display a secret.

Run --status after the viewer starts. Help only with missing settings. Reuse an existing HTTPS viewer address. If the owner has a hostname, use --https HOSTNAME to generate the exact Caddy and Discord settings. Otherwise follow the owner-controlled endpoint setup in README.md. Ask for permission before exposing a service or changing Discord settings. Use the per-application portal links printed by the checker. For a first test, have the owner DM their bot a normal request for an app from an already configured MCP server, tap Open app, interact and confirm the mirror changes. Use only the owner's private DM unless another destination was explicitly requested. Preserve normal tool permissions. Mirroring is on by default; readers of a destination can see its preview. A saved pairing, matching viewer hash, or web launch alone cannot verify an Android interaction.
