---
title: MCP Tasks
description: Run a long MCP tool in the background and return to it when it finishes or needs input.
---

# MCP Tasks

Start a tool on a configured MCP server, continue the conversation while it runs,
and return to the task when it finishes or needs your input. AgentPolyfill
implements the client side of [SEP-2663](https://github.com/modelcontextprotocol/ext-tasks/blob/cc9aaac1047a9440b07486e38f37060bbebeef4c/seps/2663-tasks-extension.md)
for MCP revision 2026-07-28. The server also needs to advertise the extension.

The Codex, Pi, OpenCode, Hermes and T3 Code with Pi integrations, and Copilot
CLI’s opt-in fallback, return to the session when a task finishes or needs
input. Muse Code and Grok Bot can start, check and cancel a job. Ask for its
status to get the result. Muse can collect a typed answer in the same chat.
Grok can collect a single-choice preference when the connector enables it.

## How updates arrive

The shared client requests status updates for each open task through
`subscriptions/listen`. These [Tasks notifications](https://modelcontextprotocol.io/extensions/tasks/overview)
work independently of MCP Events. Hosts that wake a session keep a backup
poll in case the server misses an update. If the server declines or closes
the stream, they resume normal polling. Muse and Grok use the latest update
when you ask for status. Answering a question still requires a fresh check.

## Install

### Claude Code

No plugin is needed. Claude Code supports MCP Tasks itself in eligible
profiles. [Anthropic’s requirements and UI limits](https://code.claude.com/docs/en/mcp#mcp-tasks-in-vs-code-and-the-desktop-app).

If your server offers both [Events](./events.md#native-events-in-claude-code) and Tasks,
you can ask Claude to connect the two. For example, “When `build.finished`
arrives for my branch, run `analyze_build` on that build and tell me what
failed.” The event wakes Claude. The tool call goes through the session’s
usual permissions. If the tool returns a task, Claude tracks it and handles
questions, cancellation and completion. The plugin never starts a tool
solely because an event arrived.

### Codex

```sh
codex plugin marketplace add idosal/AgentPolyfill --sparse .agents/plugins --sparse polyfills
codex plugin add mcp-tasks@agent-polyfill
```

Requires Codex 0.172+ and Node 20+. For a local checkout, pass its path alone to
`codex plugin marketplace add`, without `--sparse`. When you start a task, review
the server, tool and arguments in the start form. Declining leaves the job
unstarted. If the job later asks a question, enter your answer in its form. If
the session is open in several windows, one you have used tells you once when
the task finishes.
[Codex setup, limits and walkthrough](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/tasks/codex).

### Pi

A Pi package can carry [Tasks for its own servers](./bundled-copies#tasks).
For your other servers, install the AgentPolyfill Pi package or install Tasks
on its own from a clone.

```sh
pi install git:github.com/idosal/AgentPolyfill
# From a checkout, just Tasks
pi install ./polyfills/tasks/pi/extension
```

Requires Pi 1.6+ and Node 22+. [Pi setup, limits and walkthrough](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/tasks/pi).

### T3 Code with Pi

Install the Pi Tasks extension in the Pi profile that T3 Code uses and choose Pi
as the thread’s provider. T3 displays start approvals and task questions in its
composer. Keep the session open to receive the result in the same thread.
[T3 setup, limits and walkthrough](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/tasks/t3).

### GitHub Copilot CLI

Experimental CLI 1.0.115 and 1.0.116 start and poll tasks natively. The plugin
stays idle unless you set `MCP_TASKS_FALLBACK=1` in a profile that needs it.

```sh
copilot plugin marketplace add idosal/AgentPolyfill
copilot plugin install mcp-tasks@agent-polyfill
copilot --experimental
```

Requires Copilot CLI 1.0.115+ and Node 20+. [Copilot setup, limits and walkthrough of the fallback](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/tasks/copilot).

### OpenCode

Tasks isn't installed with `opencode plugin add`. For OpenCode 2.4.1+, add the
absolute path of `polyfills/tasks/opencode/plugin` from your clone to the
`plugins` array in OpenCode's configuration:

```json
{
  "plugins": ["/path/to/AgentPolyfill/polyfills/tasks/opencode/plugin"]
}
```

Open the project in the terminal or in OpenCode Desktop. In the global
configuration, Desktop loads it for every project.

The terminal (2.4.1) and Desktop (2.4.2) show the start request and publisher
questions in the original session. For one text field, type the value directly.
Desktop uses its experimental GUI plugin entry point. Focus the window
showing that session to answer.

[OpenCode setup, limits and walkthroughs](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/tasks/opencode).

### Hermes

Copy the contents of `polyfills/tasks/hermes/plugin/` into
`$HERMES_HOME/plugins/mcp-tasks/`, add `mcp-tasks` to `plugins.enabled`, and
let task notifications start a turn. It works with every server in
`mcp_servers`; `settings.servers` limits it to the ones you name, and
`settings.skip` leaves some out:

```yaml
plugins:
  entries:
    mcp-tasks:
      allow_gateway_injection: true
      settings:              # optional
        servers: [jobs]      # only these
```

Restart the gateway with Node 22 on its `PATH`. Ask Hermes to start a job on a
named server and return its result. Review the server, tool and complete
arguments before approving the start. If the job needs input, Hermes shows
its question. Submit your answer in the form, or close it to leave the job
waiting. These tools also work when a plugin bundles Tasks.

Use `/mcp-tasks servers` to list servers and `/mcp-tasks input TASK` to
inspect a pending question. To answer by command, add the text or JSON object
after the task ID and confirm it in the viewer.
[Hermes setup, limits and walkthrough](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/tasks/hermes).

### Muse Code

Install `mcp-task-monitor` as in [Getting started](./getting-started#muse-code).
Tasks starts with an empty allowlist. List each server and the jobs you allow
in `plugins/data/mcp-task-monitor/sources.json`. For example:

```json
{
  "sources": { "jobs": "https://jobs.example/mcp" },
  "tools": { "jobs": ["slow_report"] }
}
```

In a new session, ask Muse to run an allowed job and keep its handle. When a
job asks for one text field, Muse shows the publisher’s question and a reply
prefix. Type that prefix followed by your answer in the same chat. The plugin
checks the question again and sends the text you typed. Checking the handle
also tells you when the job finishes. Full-plugin handles last for the process,
up to an hour. A bundled copy can also show choice questions.
[Muse job recording](https://github.com/idosal/AgentPolyfill/blob/8ee83e69/docs/media/demos/muse-grok/muse-tasks.mp4)
· [Muse Tasks setup](https://github.com/idosal/AgentPolyfill/blob/main/docs/muse-grok.md#run-a-task).

### Grok Bot

Run the bundled Tasks server with an allowlist, in the same JSON form as for
Muse Code, and add it as a custom connector in **Connect apps**. Each
connector is shared across the account. For Remote HTTPS, set
`AGENTPOLYFILL_TOKEN` to a long random token from your service manager’s
secret store, then run:

```sh
PORT=8788 node polyfills/tasks/muse/plugin/dist/server.mjs --http --config /absolute/path/tasks.json
```

Put HTTPS in front of the loopback listener. In Grok, choose **Connect apps →
Add a custom connector → Remote HTTPS**, enter the URL ending in `/mcp`, and
add the header `Authorization: Bearer <token>`. For a public publisher, a
**Command** connector on the Bot’s computer is also documented.

Ask for a job and its receipt. Grok can check or cancel jobs it started.
Completion requires a status check. In a Remote HTTPS test on Grok Bot
1.3.0, the Bot returned 85 and the publisher’s job receipt.
[Grok job recording](https://github.com/idosal/AgentPolyfill/blob/8ee83e69/docs/media/demos/muse-grok/grok-tasks.mp4)
· [Grok Tasks setup](https://github.com/idosal/AgentPolyfill/blob/main/docs/muse-grok.md#set-up-grok-bot).

To let a job ask for a color or file format, add `--chat-choices` to the
reader command. Enable only jobs whose answers are ordinary preferences.
Set **Reply to task choice → Needs approval** in the connector’s tool
permissions if you want to review each answer before Grok forwards it.

Both demos used one Remote HTTPS connector in Grok Bot 1.4.0 for macOS
with **Needs approval** enabled. The reader supports one required string
choice from the publisher’s list. Other forms stay pending. A forwarded
choice cannot authenticate who clicked. Grok declined native MCP forms
in a separate test.

#### Badge proof

<Recording
  src="/media/grok-tasks-badge.mp4"
  poster="/media/grok-tasks-badge.jpg"
  :width="1280"
  :height="720"
  :autoplay="false"
  :loop="false"
  caption="The badge publisher logged the same receipt that Grok returned."
  alt="Grok offers blue or green ink, asks before forwarding Blue, and returns the print job’s receipt."
/>

#### Report export

<Recording
  src="/media/grok-tasks-report.mp4"
  poster="/media/grok-tasks-report.jpg"
  :width="1280"
  :height="720"
  :autoplay="false"
  :loop="false"
  caption="FastMCP 4.2.6 served this job through the same connector."
  alt="Grok offers PDF or CSV, asks before forwarding CSV, and shows the FastMCP sample job’s completion message."
/>

## Try it

Ask which of your MCP servers can run tasks. If a server offers a task-capable
tool, ask the agent to start it and review the server, tool and arguments in
the approval dialog. You can check its status or cancel it with the task ID.
In Muse Code and Grok Bot, ask for one of your allowlisted jobs instead.

The plugin makes a separate connection to each eligible MCP server. That
connection cannot reuse your host's OAuth sign-in.

[Remaining Tasks hosts](https://github.com/idosal/AgentPolyfill/blob/main/polyfills/tasks/host-coverage.md)
records the checks in each host, including VS Code’s Copilot Chat and
Antigravity, which have no AgentPolyfill Tasks integration.
