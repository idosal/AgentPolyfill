# Discord MCP Apps

Install once on the machine that runs your agent. Ask its bot a normal question in Discord. When an MCP tool returns an app, the bot posts a preview and **Open app**. Continue adding MCP servers through your agent’s usual settings.

## Install 0.4.15

| Agent | Install the versioned package |
| --- | --- |
| Codex | `codex plugin marketplace add idosal/AgentPolyfill@discord-mcp-apps-v0.4.15`, then `codex plugin add discord-mcp-apps@agentpolyfill-discord`. Choose **Set up** in the plugin when available. |
| Claude Code | `claude plugin marketplace add idosal/AgentPolyfill#discord-mcp-apps-v0.4.15`, then `claude plugin install discord-mcp-apps@agentpolyfill-discord`. Open the plugin configuration or invoke its **connect-discord** skill. |
| Pi | `pi install git:github.com/idosal/AgentPolyfill@discord-mcp-apps-v0.4.15`. Open Pi in your project and invoke `/skill:connect-discord`. |

For an offline catalog install, extract the release to a permanent directory. From there add `.` as the marketplace in Codex or Claude Code, then use the same plugin name. Use `pi install .` in Pi. The first configured launch needs Node 22.15+, npm access to the locked runtime dependencies, tar and a sandboxed Chromium browser. Keep the agent online while using the bot.

## Connect your bot

**If the bot already answers you in Discord**, use the gateway that owns that conversation. Hermes can use its Discord Apps integration with its existing bot credential. A discord.js gateway with a completed MCP tool-result observer can import `attachDiscordApps` from the packaged `gateway.mjs`, pass its connected `client` and agent `host`, then pass `viewer.forMessage(message)` as the app observer for that specific turn. Call `viewer.close()` when the gateway stops. A connector without that observer needs an adapter. Installing a second gateway on its token can cause duplicate replies.

**For a new personal gateway**, choose the trusted project your agent normally uses. A paired profile starts a dedicated agent conversation for each authorized Discord route. The package supports individually owned Discord applications. Use the Developer Portal to create your bot if needed.

- **Claude Code** can save an optional masked bot token in its secure plugin settings. Selecting a project directory along with that token enables the personal gateway. Leave the fields empty for existing gateways.
- **macOS and Linux** can use `--secure` to enter the token privately. It goes into macOS Keychain or a Linux Secret Service store with `secret-tool`. On a desktop the agent can open the private entry dialog. On a remote headless host use an interactive terminal or your service manager.
- **Service-managed agents** can inject `AGENTPOLYFILL_DISCORD_BOT_TOKEN` into setup and the plugin process and select `--env`. Persistence and access depend on the service manager.
- **Existing protected files** remain supported. These contain the raw token on disk. On macOS or Linux the file must belong to you and be owner-only. On Windows protect it with your user account’s file permissions. The plugin stores a reference to the credential, the project, the bot ID and the viewer port. Keep the token out of chat, command arguments, logs and source control.

The connect skill invokes `node /installed/plugin/connect.mjs HOST --status`. For direct pairing replace `--status` with `--secure`, `--env`, or your private file path, followed by the absolute project directory and optional port. Another pairing cannot silently replace this profile's project or bot. To switch or forget a pairing, close the host, clear its native plugin settings if used, and remove only `discord-mcp-apps/connection.json` in its profile. Delete the credential from its original store separately if desired. Existing 0.4.14 pairings continue to use their original file.

## Open the first app in your private DM

1. Run the agent on the machine serving your viewer. Reuse your stable HTTPS endpoint. If you own an HTTPS reverse proxy on that machine, point a dedicated hostname to `127.0.0.1:8787`; for example a Caddy site block with your hostname and `reverse_proxy 127.0.0.1:8787` supports HTTP and WebSockets. Run the setup helper with `HOST --https your.hostname` to print the exact site block and application mapping. Point your DNS to the server and allow HTTPS. For a machine behind NAT, use a persistent tunnel you control and understand which operator terminates TLS. [Caddy reverse proxy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)
2. Open the application-specific link printed by setup. Enable Activities, select **Android** under supported platforms if needed, and map **/** to that hostname. If Discord requires an OAuth redirect and none is configured, add the redirect required for this Activity setup. Re-run **connect-discord** or `--status`. It identifies the bot, checks the local viewer and compares the viewer Discord serves with this release. Mobile platform selection still requires confirmation. [Discord Activity setup](https://docs.discord.com/developers/activities/building-an-activity)
3. In your private bot DM, send a normal request that uses one of your configured MCP servers. Tap **Open app** and change something in the app. Confirm that you see the result and the updated DM preview. Channel readers can see mirrored previews. One owner controls the app. Codex app-visible calls to the same ordinary MCP server use native permissions without a second approval. Optional MCP capabilities and hosted aggregate connectors depend on the agent.

The viewer and renderer run under your control. Discord delivers the Activity and receives the preview. The plugin does not require a shared AgentPolyfill viewer. Do not run the earlier standalone gateway alongside the plugin for the same bot.
