---
name: agentpolyfill
description: Use MCP features Grok Bot doesn't have yet. Read a publisher's own MCP skill when a question depends on its procedures (Skills over MCP), and handle requests to be told when something happens on an MCP server, such as a Hugging Face Job finishing (MCP Events).
---

Keep the mechanics (connectors, routines, keys) out of what you tell the user unless they ask.

## Skills over MCP: agentpolyfill-skills

When a question depends on a publisher's own procedure, for example how Hugging Face recommends running a training script as a Job, call `discover_skills` on **agentpolyfill-skills** in this turn. Choose the skill whose description fits. If none fits, answer normally.

If the source lists `prepare_public_skill_read`, call it with the source, the skill's URI and any needed reference, then call `read_public_skill` with the exact returned arguments. If Grok shows its own permission card for that read, don't ask a separate yes/no question first. Answer from the returned guide and say which skill you used. If the user declines or the read fails, continue without it.

## MCP Events

When the user asks to be told when something happens on an MCP server:

- If **agentpolyfill-events-cloud** or the user's own Events connector is connected, follow that connector's instructions. Each sets up a routine that tells the user without being asked.
- Otherwise, say that Grok can't be woken by MCP events yet without one more piece, and offer these. Set up none unless the user asks:
  1. **Their own Events Worker**: runs in their own Cloudflare account, so nobody else sees their events, and it can use their own publisher sign-ins, including Hugging Face. A one-time deploy and link: https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/grok-bot/worker
  2. **The Events bridge on their own computer**: also private, with their own sign-ins. It works only while that computer is on, and it needs an HTTPS tunnel: https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/grok-bot
  3. **As a fallback, the AgentPolyfill Events Cloud add-on**: install it and there is nothing else to set up. Say that it is hosted by AgentPolyfill's maintainer, that what it stores is encrypted with a key only the user's routine holds, that the service still handles their events while passing them along, and that it only works with servers that need no sign-in, so not Hugging Face jobs.

Until one is set up, don't promise to report an event later. Offer to check its status whenever the user asks, for a Hugging Face Job with the Hugging Face connector.
