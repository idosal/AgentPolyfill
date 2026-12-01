# AgentPolyfill for Grok Bot (prototype)

One plugin that adds Skills over MCP and MCP Events to Grok Bot. Both connectors run on the Bot's own computer, so installing it sends nothing to any AgentPolyfill service.

- **Skills over MCP** (`agentpolyfill-skills`): Grok finds a publisher's MCP skills and reads the one that fits. Hugging Face's public catalog is the default. To approve each read in chat, optionally set the connector's Read public skill tool to Needs approval.
- **MCP Events** (`agentpolyfill-events`): ask Grok to watch an event, such as a Hugging Face Job's `job.status_changed`. Set the `HF_TOKEN` plugin variable for events on your own Hugging Face account.

## Event delivery

The plugin's events connector is local, and Grok's routines can only watch remote connectors, so Grok reports an event the next time you write rather than on its own. For alerts without asking there are two options, and Grok offers both when you set your first watch:

| Option | Where watches live | Grok tells you | An AgentPolyfill operator sees your events | Setup |
|---|---|---|---|---|
| Local (this plugin) | On the Bot's computer | The next time you write | No | None |
| Your own Events Worker | Your Cloudflare account | Without asking, through a webhook routine | No | Deploy and link once ([guide](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/grok-bot/worker)) |
| AgentPolyfill Events Cloud (optional add-on, [`../grok-bot-events-cloud`](../grok-bot-events-cloud)) | A hosted service | Without asking, through a "Watch an app" routine | Yes | Install the add-on |

In one Events Cloud test the bot reported an event about 11 minutes after it happened. Events Cloud holds no sign-ins, so it works only with servers that offer events without one, which excludes Hugging Face jobs.

## Build

From the repository root:

```sh
node plugins/grok-bot/build.mjs
```
