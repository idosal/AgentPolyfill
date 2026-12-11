---
description: mcp-apps-cli renders MCP Apps inline in the Claude Code terminal, with mouse and keyboard. Graphics in iTerm2, kitty and Ghostty, character cells elsewhere. Pi and the OpenCode terminal have their own Apps adapters.
---

# Apps

`mcp-apps-cli` brings MCP Apps to the Claude Code terminal. When Claude calls a
tool that ships an [MCP App](https://github.com/modelcontextprotocol/ext-apps),
the app's interface appears inline, under the tool call, and you can click,
drag and type into it. Existing MCP servers work unmodified. It implements MCP
Apps (`io.modelcontextprotocol/ui`) as published in `specification/2026-01-26`
(Stable), plus `ui/download-file` from the draft.

- **Graphics** in terminals that show images: iTerm2 3.5+, kitty and Ghostty.
- **Character cells** everywhere else: Terminal.app, VS Code, tmux and so on.
  Text, including chart labels, uses text characters.

<Recording
  cut="apps"
  alt="Claude Code displays DOOM, a CPU chart and a draggable 3D model inline. A terminal without image support displays the chart with text characters."
  caption="DOOM, a system monitor and a 3D model in the Claude Code terminal."
/>

## Messages

The MCP Apps extension for iMessage opens an agent's app reply inside
Messages. A gateway on your Mac keeps the original tool input, result and MCP
connection, and the reply arrives as a card. Tap it to open the server's own
app. Hermes and Claude Code Channels can also send direct replies from hosted
servers, which the recipient opens without reaching your Mac. Codex, T3 Code,
Pi, OpenCode, Copilot CLI, Cursor, Antigravity and Grok Bot use the gateway.
The extension is built from source in Xcode and is not yet on the App Store.
[Setup, agents and limits](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/apps/imessage).

## Mobile browser

The [mobile MCP Apps gateway](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/apps/mobile)
turns a tool's captured result into a one-time browser link. Its connector
guide covers Grok Bot, Muse Personal Agent and ChatGPT Dots, including
which steps still need live account and device checks.

## Pi

A Pi package can carry [Apps for its own servers](./bundled-copies#apps).
For Apps across your servers in the interactive Node builds of Pi 1.6.0,
1.6.1 or 1.7.0, install Chrome or Chromium and the Apps-only release,
then restart Pi:

```sh
pi install git:github.com/idosal/AgentPolyfill@pi-mcp-apps-v0.1.1
```

If you already use the full Pi package, run `/mcp-app` for the renderer setup
instead. After setup, use `/mcp-app` after calling an app-enabled MCP tool.
Pi asks before inspecting the app and again before sharing the tool’s input
and result. In fullscreen mode, the view takes clicks, drags, scrolling and
keys, in full-color graphics where Pi’s terminal image renderer is available
and in colored character cells elsewhere.
[Setup, supported interactions and walkthroughs](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/apps/pi).

## OpenCode

OpenCode 2.5 Desktop shows MCP Apps itself when you turn on its experimental
MCP Apps flag (`"experimental": {"mcp_apps": true}` in `opencode.json`). An
experimental plugin brings the same apps to the OpenCode terminal: after a tool
returns one, `/mcp-app` opens it in the session's side panel, where you work it
with the mouse and keyboard. OpenCode reads the app and runs its tool calls over its own
connection, with its sign-in and permission rules, so servers that need you to
sign in work too.
[Setup and limits](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/apps/opencode).

## Install

```
/plugin install mcp-apps-cli --marketplace idosal/AgentPolyfill
```

Start a new Claude Code session after installation. Apps requires a Chromium-based browser. The fullscreen layout forwards clicks and keystrokes to the app.

See [Getting started](./getting-started) for host prerequisites and configuration.

## Try it

A hosted demo server serves classic shareware games from archive.org, played
in the app's view:

```bash
claude mcp add --transport http arcade https://mcp-apps-arcade.idosalomon.workers.dev/mcp
```

Start `claude` and ask:

> Find a shareware game in the arcade and load it.

Claude Code asks whether to allow the tool, as it does for any MCP tool, unless
your permission rules already allow it. The app appears under the call.

## From install to the first app

1. **Install.** Nothing is asked. The four settings below start at their
   defaults; the install's note that they are "not yet set" needs no action.
2. **Add an MCP server that has apps**, as you add any server.
3. **Start `claude` and ask** for something the server's app shows.

What else can come up, once each:

- **No Chromium browser installed.** The view says so, and the plugin offers to
  download Chrome for Testing's headless shell (about 100 MB, from Google). Say
  no and views stay closed: install Chrome, Edge, Chromium or Brave, or point
  `MCP_APPS_CLI_CHROME` at one, and the next view opens. The offer is not
  repeated.
- **Not in fullscreen.** After the first view appears, the plugin offers to
  switch Claude Code to its fullscreen layout, the only one that passes clicks
  and keys to a view (Claude Code restarts and resumes the conversation). Say
  no and views stay view-only; `/tui fullscreen` switches later. Not offered in
  tmux, or if you chose the main screen yourself (`CLAUDE_CODE_NO_FLICKER=0`).
- **Mouse reporting off in your terminal.** Clicks don't reach the view. Check
  iTerm2's Settings → Profiles → Terminal → Enable mouse reporting, and in tmux,
  `set -g mouse on`. A plugin cannot change a terminal's settings.
- **An app asks to send Claude a message, open a link or save a file.** You are
  asked, with a choice to allow that app's messages or links for the rest of
  the session. Say no and nothing is sent, opened or saved.

## Requirements

- **Claude Code** 2.1.329 or later (the version it is tested with).
- **macOS** (Apple Silicon or Intel), **Linux** (x64 or Arm64, any
  distribution) or **Windows** x64. Windows is new: its helper passes the same
  checks on GitHub's Windows machines, but it hasn't yet been used in a Claude
  Code session on Windows.
- **Chrome**, or another Chromium-based browser (Edge, Chromium, Brave). Views
  run in a headless copy of it.
- **Clicking into views** needs Claude Code's fullscreen layout, and mouse
  reporting on in your terminal. Outside fullscreen, views are view-only.

## Using it

When Claude calls a tool with an MCP App, the app appears under the call, sized
to fit. Click into it to use it; **Esc** gives the keyboard back (**ctrl+]**, or
**esc** in the view's header, sends the app an Escape). A view taller than its
box scrolls with PgUp/PgDn. The header moves the view: **fullscreen**, **pane**
(beside the chat, still running) or **back to the chat**. The app follows
Claude Code's theme.

## Settings

In `/config`:

| Setting | Default | Choices |
|---|---|---|
| App tool calls: an app calling its own server's tools | rules: what your permission rules allow runs, and you're asked where they would ask | rules, ask (always), allow (without asking, as Claude Desktop does) |
| App messages: an app sending Claude a message | ask, as Claude Desktop does | ask, fill (put it in your prompt), allow |
| Offer fullscreen | ask once | ask, never |
| Offer a browser download | ask once | ask, never |

Your deny rules apply to an app's tool calls in every mode, and where Claude
Code can't check its rules for a tool, you're asked whatever the setting. An app
may ask to run only a tool its server lists. Opening a link or saving a file
from an app always asks.

## Limits

- **Servers that need sign-in (OAuth) don't show apps yet.** Claude Code doesn't
  give plugins the UI metadata of a tool or of a resource, so the helper opens
  its own connection to each server, from your MCP config, and that connection
  can't sign in.
- **No apps from claude.ai connectors or plugins' servers**, nor from a server
  named both on `claude`'s command line (`--mcp-config`) and in a config file,
  nor any at all under a managed MCP policy.
- **Clicks and keys** reach a view only in the fullscreen layout. There's no
  mouse wheel over inline views (use PgUp/PgDn), and a paste goes to the prompt.
- **Memory:** Chrome takes about 260 MB while views are open, plus 120–350 MB
  per live view. At most 3 views stay live, and a view you scrolled away from and
  never used sleeps after 10 minutes.
- **Cells** are one character each: wide characters show as `?`.

### In T3 Code

[T3 Code](https://github.com/pingdotgg/t3code) shows MCP Apps itself, for
Codex and for Claude Code 2.1.301 or newer, on desktop, web and phone. Don't
use this polyfill for Claude Code sessions run from T3 Code.

## Spec

Where it departs from MCP Apps 2026-01-26:

- **Default CSP.** When an app declares no `ui.csp`, views get basic-host's
  default policy, which allows `eval` and `blob:` and still opens no other
  domain, instead of the spec's `default-src 'none'`. Apps that run code they
  generate, like the three.js example, need it.
- **Display modes.** A terminal has no floating windows: fullscreen is a view as
  tall as the terminal, and picture-in-picture is a pane beside the chat.
- **`platform`** is sent as `"desktop"`; the spec has no value for a terminal.

[`docs/COMPLIANCE.md`](https://github.com/idosal/AgentPolyfill/blob/main/polyfills/apps/claude-code/docs/COMPLIANCE.md)
goes through the spec clause by clause (each MUST, SHOULD and MAY, with its
test), and says how the plugin is checked: a TLA+ model of which server a view's
app comes from and what it may make happen, checked with TLC within stated
bounds, the server gate checked over every case, and property-based tests.

## Security

- **Only servers Claude Code uses.** The helper opens its own connection to a
  tool's MCP server only when Claude Code says it is connected to that server
  in this session under that name, and only to the config entry Claude Code
  would use. Each request the helper then sends to a server waits for Claude
  Code's yes, asked for that request; when Claude Code stops using the server,
  what the helper has in flight to it is cancelled and its connection closed.
  Credentials in your environment (`ANTHROPIC_*`, `AWS_*`, `GITHUB_*` and the
  like) are never put into a remote server's address or headers.
- **An app's tool calls follow your permission rules** by default.
- **Each view runs in a sandboxed iframe** inside a dedicated headless Chrome,
  under the app's Content Security Policy, one browser context per view.
  Chrome's own sandbox and its local-network checks stay on; a view of a server
  on your machine or local network may reach that network.
- **A view's cookies and storage** are saved, readable only by you, in the
  plugin's data folder, and deleted after 30 days unused.
- **The plugin sends nothing anywhere.** Network traffic is the apps' own
  (limited by their CSP), the MCP servers Claude Code uses, and, if you accepted
  it, the Chrome download from Google and its update checks.
- **It never reads Claude Code's stored credentials.** The helper answers only
  requests that carry its per-session token, on a local endpoint only you can
  open.

[`SECURITY.md`](https://github.com/idosal/AgentPolyfill/blob/main/polyfills/apps/claude-code/SECURITY.md)
lists what is checked and what isn't protected.

## When Claude Code supports MCP Apps itself

The plugin draws views only in an interactive terminal session. Claude Code's
desktop app renders MCP Apps itself, and `claude -p` and the Agent SDK are left
alone. In the terminal it cannot tell whether Claude Code has started rendering
MCP Apps natively, because a mod cannot see what Claude Code's own MCP client
supports. When it does, turn the plugin off:

```bash
claude plugin disable mcp-apps-cli@agent-polyfill
```

or remove it with `claude plugin uninstall mcp-apps-cli@agent-polyfill`.

## More

On GitHub, in [`polyfills/apps/claude-code`](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/apps/claude-code):
the full [`README.md`](https://github.com/idosal/AgentPolyfill/blob/main/polyfills/apps/claude-code/README.md),
how it works and how to build it from source.
