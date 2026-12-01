# AgentPolyfill Events Cloud for Grok Bot (optional add-on, prototype)

Install this add-on, next to the AgentPolyfill plugin, to have Grok tell you about MCP events without asking. It adds one remote connector, `agentpolyfill-events-cloud`, with no sign-in: Grok keeps a private watch key in a "Watch an app" routine, which reports each new event. In one test the bot reported an event about 11 minutes after it happened.

**It is hosted, so it is the fallback.** What it stores, your watches and recent events, is encrypted with a key derived from the private key in your routine, which the service never stores. It still handles your events while it passes them along. To keep them entirely your own, run your own [Events Worker](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/grok-bot/worker), the [Events bridge](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/grok-bot) on your own computer, or [your own copy of the service](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/grok-bot/cloud#run-your-own-copy), one click to deploy.

It holds no sign-ins, so it works only with servers that offer events without one; Hugging Face jobs are not among them. The service: [`polyfills/events/grok-bot/cloud`](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/grok-bot/cloud).
