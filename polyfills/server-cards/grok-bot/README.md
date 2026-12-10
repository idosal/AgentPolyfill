# Server Cards and ARD for Grok Bot

The AgentPolyfill Grok Bot plugin ([`plugins/grok-bot`](../../../plugins/grok-bot)) includes this lookup as a connector, `agentpolyfill-discovery`, whose read-only `find_mcp_servers` tool takes the same options ([`src/server.ts`](src/server.ts)). Nothing else needs installing.

From this folder run `node skills/server-card-connector/scripts/card-to-connector.mjs buildkite.com`. Add `--ard` to include the domain's ARD directory and links. Use `--server <identifier>` to choose between entries, `--set name=value` for a public parameter and `--json` for structured output.

The team skill tells Grok to offer matching servers and listed public values as chat choices. Skipping ends the lookup. In the terminal, make the same selection with `--server` or `--set`.

Review the suggested name, remote URL, header names and OAuth settings. Enter secrets directly in **Connect apps → Add a custom connector**. A saved custom connector applies across the account. For a public, credential-free Streamable HTTP endpoint, `--draft-for BOT_UUID` prepares a message the owner can review and send in Grok. Looking up a card or opening the draft leaves the connector uninstalled.

To package the helper as a team skill, see the [host guide](../../../docs/muse-grok.md). When a team skill's bundled script is unavailable on the Bot computer, the operator can run the same standalone Node command locally. For development, run `npm ci`, `npm run build` and `npm test` here.
