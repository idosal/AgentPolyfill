# AgentPolyfill for Grok Bot (prototype)

One plugin that adds Skills over MCP and MCP Events to Grok Bot. Install it and both work: there is nothing to connect, sign in to, deploy or paste.

| Connector | Runs | What it does |
|---|---|---|
| `agentpolyfill-skills` | On the Bot's computer (command) | Grok finds a publisher's MCP skills and reads the one that fits. Hugging Face's public catalog is the default. To approve each read in chat, optionally set the connector's Read public skill tool to Needs approval. |
| `agentpolyfill-events` | [AgentPolyfill Events Cloud](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/grok-bot/cloud) (remote, no sign-in) | Ask Grok to tell you when something happens on an MCP server. Grok keeps a private watch key in a "Watch an app" routine, which reports each new event without being asked. |

Grok's "Watch an app" trigger only watches remote connectors, which is why Events is hosted. In one test, the bot reported an event about 11 minutes after it happened; Grok sets how often the trigger checks.

Hugging Face job events are not available yet: Hugging Face's MCP server offers Events only to a signed-in user, and the hosted connector holds no sign-ins. For your own deployment, with your own credentials, see the self-hosted [Grok Bot Events Worker](https://agentpolyfill.com/guide/events#in-grok-bot).

## Build

From the repository root:

```sh
node plugins/grok-bot/build.mjs
```
