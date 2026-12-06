# AgentPolyfill Events Cloud for Grok Bot (optional add-on, prototype)

Install this add-on, next to the AgentPolyfill plugin, to have Grok tell you about MCP events without asking. It adds one remote connector, `agentpolyfill-events-cloud`, with no sign-in: Grok keeps a private watch key in a "Watch an app" routine, which reports each new event. Grok checks every 10 minutes unless you ask for another interval.

**It is hosted, so it is optional.** What it stores, your watches and recent events, is encrypted with a key derived from the private key in your routine, which the service never stores. It still handles your events while it passes them along. To keep them entirely your own, run [your own copy of the service](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/grok-bot/cloud#run-your-own-copy), one click to deploy, instead of installing this.

**Servers that need a login**, such as Hugging Face: Grok adds the AgentPolyfill plugin's sign-in helper to your Mac and runs it. Depending on your Grok settings, it may ask you to allow each first. The helper's page opens in your browser and asks you to continue, and you sign in once on the server's own page. The login stays in your Mac's Keychain and is never sent to this service or to Grok; only the events are. They arrive while your Mac is on. [How it works](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/grok-bot/mac).

The service: [`polyfills/events/grok-bot/cloud`](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/grok-bot/cloud).
