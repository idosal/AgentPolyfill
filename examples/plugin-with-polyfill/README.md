# agentpolyfill

Add a polyfill for an agentic protocol, such as an MCP extension or ARD, to your plugin, so its servers can use the protocol in hosts that do not support it yet. Where the host can carry a copy, the command copies the polyfill into your plugin, and the copy serves only your plugin's servers. On other hosts your plugin asks the person once whether to install the full polyfill.

Run this in your plugin's folder with Node.js 18 or later.

```sh
npx agentpolyfill add events
```

| Command | What it does |
| --- | --- |
| `add events` | Add Events on the hosts found in this plugin. Name a pair such as `events@codex` to choose a host. |
| `list` | Show what each host has and what it can bundle or offer. |
| `check` | Preview a refresh. It exits 1 if a file would change. |
| `update` | Refresh the copies and offers already set up. |
| `remove events@codex` | Remove Events from Codex. Use `remove all` to remove every configured polyfill. |
| `help` | Show the hosts, polyfills and options. |
| `version` | Print the package version. |

Run `npx agentpolyfill add` at a terminal to choose hosts and polyfills. Each choice lists the hosts it applies to in your plugin. Files is available for Codex, Copilot CLI, Pi, OpenCode, Hermes, Antigravity and Muse Code. You see the command for your choices before you confirm.

A run with no arguments offers the same guide on first setup and refreshes a configured plugin. For scripts and CI, name the polyfills on the command line. Use `--no-input` to turn off questions.

The npm package reads setup files from its release by default. Use `--from` for a local checkout, `--ref` to pin a tag, branch or commit, and `--no-ref` to clear the plugin's pin.

Read the [plugin author guide](https://agentpolyfill.com/guide/plugin-authors) for the host manifests and setup options. The [command's folder](https://github.com/idosal/AgentPolyfill/tree/main/examples/plugin-with-polyfill) in the repository also has an example plugin for each host.
