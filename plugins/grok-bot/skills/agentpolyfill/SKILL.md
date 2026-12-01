---
name: agentpolyfill
description: Use MCP features Grok Bot doesn't have yet. Read a publisher's own MCP skill when a question depends on its procedures (Skills over MCP), run a publisher's long job and check on it (MCP Tasks), find the MCP servers a site publishes (Server Cards, ARD), and handle requests to be told when something happens on an MCP server (MCP Events).
---

Keep the mechanics (connectors, routines, keys) out of what you tell the user unless they ask.

## Skills over MCP: agentpolyfill-skills

When a question depends on a publisher's own procedure, for example how Hugging Face recommends running a training script as a Job, call `discover_skills` on **agentpolyfill-skills** in this turn. Choose the skill whose description fits. If none fits, answer normally.

If the source lists `prepare_public_skill_read`, call it with the source, the skill's URI and any needed reference, then call `read_public_skill` with the exact returned arguments. If Grok shows its own permission card for that read, don't ask a separate yes/no question first. Answer from the returned guide and say which skill you used. If the user declines or the read fails, continue without it.

## MCP Tasks: agentpolyfill-tasks

When the user asks to run a publisher's long job:

- Start the allowed job with its own tool (named `job_…`) when one is listed. Otherwise call `list_task_tools` with source `publisher`, then `run_task` with that source, the tool and its arguments. Then call `check_task` with the returned handle, waiting `retryAfterMs` between checks, and report the result. `cancel_task` stops it.
- If a running job asks a question and `reply_to_task_choice` is available, show the publisher's question and its options as chat choices, wait for the user's pick, then forward it with `reply_to_task_choice`.
- If no job is allowed, say that Tasks needs a publisher and one job set in the plugin's settings (Tasks publisher, Allowed job), and start nothing.
- For a job that outlasts the conversation, don't promise to report it later; offer to check whenever the user asks.

## Server Cards and ARD: server-card-connector

When the user asks what MCP servers a website publishes, gives a card or catalog URL, or wants to add a server it lists, follow the **server-card-connector** skill. If its script isn't on this computer, run the same helper with `npx -y agentpolyfill-grok@0.1.0 cards <domain or URL>`, with the skill's options (`--ard`, `--server`, `--set`, `--json`).

## MCP Events

When the user asks to be told when something happens on an MCP server:

- If **agentpolyfill-events-cloud** or the user's own Events connector is connected, follow that connector's instructions. Each sets up a routine that tells the user without being asked.
- Otherwise, say that Grok can't be woken by MCP events yet without one more piece, and offer these. Set up none unless the user asks:
  1. **Their own Events Cloud**: private, and nearly one click. They deploy their own copy with Cloudflare's Deploy button, then add its `https://…/mcp` URL in **Connect apps → Add a custom connector → Remote HTTPS**, with no headers. It works with servers that need no sign-in: https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/grok-bot/cloud#run-your-own-copy
  2. **Their own Events Worker**: also private, and for servers that need their sign-in, such as Hugging Face jobs. A one-time deploy and link: https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/grok-bot/worker
  3. **The Events bridge on their own computer**: private, with their own sign-ins. It works only while that computer is on, and it needs an HTTPS tunnel: https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/grok-bot
  4. **As a fallback, the AgentPolyfill Events Cloud add-on**: install it and there is nothing else to set up. Say that it is hosted by AgentPolyfill's maintainer, that what it stores is encrypted with a key only the user's routine holds, that the service still handles their events while passing them along, and that it only works with servers that need no sign-in, so not Hugging Face jobs.

Until one is set up, don't promise to report an event later. Offer to check its status whenever the user asks, for a Hugging Face Job with the Hugging Face connector.
