# MCP Tasks for Grok Bot

Grok can start an allowed job, check its status, and cancel it. With `--chat-choices`, a running job can ask you to pick one option in the chat. Set **Reply to task choice → Needs approval** to review the answer before Grok sends it to the publisher. Use this for ordinary preferences such as ink color or file format.

Denying **Reply to task choice** withholds the answer. The job can stay pending. To require approval for starting a job, set **Needs approval** on both `run_task` and each named job tool that can start it. Set it on `cancel_task` to review cancellation.

[Set up the Tasks connector](../../../docs/muse-grok.md#set-up-grok-bot) or [read the Tasks guide](https://agentpolyfill.com/guide/tasks#grok-bot).

Both recordings use the same connector in Grok Bot 1.4.0 for macOS.

## Badge proof

<a href="https://github.com/idosal/AgentPolyfill/blob/media/docs/media/demos/muse-grok/grok-tasks-badge.mp4">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="../../../docs/media/demos/muse-grok/grok-tasks-badge.jpg">
    <img src="https://raw.githubusercontent.com/idosal/AgentPolyfill/media/docs/media/demos/muse-grok/grok-tasks-badge.gif" alt="Grok offers blue or green ink, asks before forwarding Blue, and returns the print job’s receipt.">
  </picture>
</a>

[Watch the badge proof (24 seconds)](https://github.com/idosal/AgentPolyfill/blob/media/docs/media/demos/muse-grok/grok-tasks-badge.mp4).

## Report export

<a href="https://github.com/idosal/AgentPolyfill/blob/media/docs/media/demos/muse-grok/grok-tasks-report.mp4">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="../../../docs/media/demos/muse-grok/grok-tasks-report.jpg">
    <img src="https://raw.githubusercontent.com/idosal/AgentPolyfill/media/docs/media/demos/muse-grok/grok-tasks-report.gif" alt="Grok offers PDF or CSV, asks before forwarding CSV, and shows the FastMCP sample job’s completion message.">
  </picture>
</a>

[Watch the report export (24 seconds)](https://github.com/idosal/AgentPolyfill/blob/media/docs/media/demos/muse-grok/grok-tasks-report.mp4).
