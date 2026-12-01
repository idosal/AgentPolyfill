# AgentPolyfill for Grok Bot (prototype)

Adds Skills over MCP to Grok Bot, and offers MCP Events when you ask for them. The plugin's connector runs on the Bot's own computer, so installing it sends nothing to any AgentPolyfill service.

**Skills over MCP** (`agentpolyfill-skills`): Grok finds a publisher's MCP skills and reads the one that fits. Hugging Face's public catalog is the default. To approve each read in chat, optionally set the connector's Read public skill tool to Needs approval.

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
