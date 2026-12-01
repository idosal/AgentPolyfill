# AgentPolyfill for Grok Bot (prototype)

Adds Skills over MCP, MCP Tasks, Server Cards and ARD to Grok Bot, and offers MCP Events when you ask for them. Everything in the plugin runs on the Bot's own computer, so installing it sends nothing to any AgentPolyfill service.

| Feature | In the plugin | What Grok does |
|---|---|---|
| Skills over MCP | `agentpolyfill-skills` connector | Finds a publisher's MCP skills and reads the one that fits. Hugging Face's public catalog is the default. To approve each read in chat, optionally set the connector's Read public skill tool to Needs approval. |
| MCP Tasks | `agentpolyfill-tasks` connector | Starts the one job your plugin settings allow on a publisher that offers MCP Tasks, checks it and cancels it. Off until you set **Tasks publisher** (a credential-free https URL) and **Allowed job**. With **Chat choices** on, a running job can ask a single-choice preference through chat buttons; set Reply to task choice to Needs approval to review each answer. |
| Server Cards and ARD | `server-card-connector` skill | Looks up the MCP servers a domain publishes, through its Server Cards or ARD directory, and prepares the connector settings for you to review and save. It sends read-only requests and never asks for a secret. |

## MCP Events

For an MCP server, Grok's routines can be woken only by watching a remote connector or by a webhook, so MCP Events needs one more piece. When you ask Grok to tell you when something happens on an MCP server, it offers three:

| Option | Runs | Who handles your events | Publisher sign-ins (Hugging Face jobs) | Setup |
|---|---|---|---|---|
| Your own Events Worker | Your Cloudflare account | Only you | Yes | Deploy and link once ([guide](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/grok-bot/worker)) |
| The Events bridge | Your own computer, while it is on, behind an HTTPS tunnel | Only you | Yes | Run and link once ([guide](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/grok-bot)) |
| AgentPolyfill Events Cloud (fallback) | A hosted service ([optional add-on](../grok-bot-events-cloud)) | The service, in transit; it stores them encrypted with your routine's key | No | Install the add-on |

Each wakes Grok when an event arrives: your own Worker and the bridge through a webhook routine, Events Cloud through a "Watch an app" routine. In one Events Cloud test the bot reported an event about 11 minutes after it happened.

## Build

From the repository root:

```sh
node plugins/grok-bot/build.mjs
```
