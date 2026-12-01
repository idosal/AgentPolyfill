# AgentPolyfill for Grok Bot (prototype)

One plugin that adds Skills over MCP and MCP Events to Grok Bot. Grok runs both connectors on the Bot's own computer, so there is no Mac, tunnel or key to paste.

- **Skills over MCP** (`agentpolyfill-skills`): Grok finds a publisher's MCP skills and reads the one that fits. Hugging Face's public catalog is the default. Set **Read public skill → Needs approval** on the connector to approve each read in chat.
- **MCP Events** (`agentpolyfill-events`): watch an event, such as a Hugging Face Job's `job.status_changed`. Set the `HF_TOKEN` plugin variable for events on your own Hugging Face account.

## Event delivery

| Mode | Watches live | Grok Bot hears about an event | Setup |
|---|---|---|---|
| Local (default) | On the Bot's computer | The next time you write, or when you ask | None |
| AgentPolyfill Cloud (planned) | A hosted AgentPolyfill hub | Without being asked, through a "Watch an app" routine | Authorize the connector |
| Your own Worker | Your Cloudflare account | Without being asked, through a webhook routine | Deploy and link once |

Local mode can't wake the Bot by itself because Grok's routine triggers only watch remote connectors. Tested in Grok Bot on December 1, 2026: watches and cursors persisted across process restarts, and a five-minute scheduled routine did not run.

## Build

From the repository root:

```sh
node plugins/grok-bot/build.mjs
```
