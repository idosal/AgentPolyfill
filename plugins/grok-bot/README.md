# AgentPolyfill for Grok Bot

Adds Skills over MCP, MCP Tasks, Server Cards and ARD to Grok Bot, and offers MCP Events when you ask for them. The plugin carries everything it runs, and all of it runs on the Bot's own computer, so installing it downloads nothing else and sends nothing to any AgentPolyfill service. The exceptions are for MCP Events: a small helper, which Grok adds to your Mac only if you sign in to a server there, and the Events Cloud, which Grok uploads to your own Cloudflare account only if you ask it to.

| Feature | In the plugin | What Grok does |
|---|---|---|
| Skills over MCP | `agentpolyfill-skills` connector | Finds a publisher's MCP skills and reads the one that fits. Hugging Face's public catalog is the default. To approve each read in chat, add an **Always ask** rule such as "Reading a publisher's MCP skill" (see below). |
| MCP Tasks | `agentpolyfill-tasks` connector | Starts, checks and cancels a long job on an MCP server that offers MCP Tasks, when you ask for it and name the server. Grok reviews each start and may ask you first; to be asked every time, add an **Always ask** rule such as "Starting an MCP Tasks job" (see below). To limit it to one job, set **Tasks publisher** (a credential-free https URL) and **Allowed job** in the plugin's settings. With **Chat choices** on, a running job can ask a single-choice preference through chat buttons. |
| Server Cards and ARD | `agentpolyfill-discovery` connector | Finds the MCP servers a website publishes, through its Server Cards or ARD directory, and gives you the connector settings to review and save. Read-only GET requests; it never asks for a secret. |

Grok Bot has no per-tool approval settings for a plugin's connectors. To be asked before an action every time, add a rule under **Settings → Permissions → Always ask**.

## MCP Events

For an MCP server, Grok's routines can be woken only by watching a remote connector or by a webhook, so MCP Events needs one more piece, the Events Cloud. When you ask Grok to tell you when something happens on an MCP server, it offers these, in this order:

| Option | Runs | Who handles your events | Setup |
|---|---|---|---|
| Your own Events Cloud | Your Cloudflare account | Only you | Grok sets it up through Cloudflare's connector, then you add its URL as a custom connector; or use the Deploy button ([guide](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/grok-bot/cloud#run-your-own-copy)) |
| The watcher | Your Mac, which stays on | Only you | Run it from the host kit with a webhook-only routine ([guide](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/grok-bot#install-and-try-one-alert)) |
| AgentPolyfill Events Cloud | A hosted service ([optional add-on](../grok-bot-events-cloud)) | The service, in transit; it stores them encrypted with your routine's key | Install the add-on |

Either Events Cloud works with any MCP server that offers events when asked:

- **No login needed:** nothing more to do.
- **Login needed, such as Hugging Face Jobs:** Grok adds a small helper from this plugin to your Mac and runs it. Depending on your Grok settings, it may ask you to allow each first. The helper's page opens in your browser and asks you to continue, and you sign in once on the server's own page. The login stays in your Mac's Keychain and never goes to Grok or the Events Cloud. These events arrive while your Mac is on ([how it works](https://github.com/idosal/AgentPolyfill/tree/main/polyfills/events/grok-bot/mac)).

Grok checks for new events every 10 minutes unless you ask for another interval.

## Install

1. In Grok Build, open **Customize → Plugins → Add → From GitHub Repository** and import `https://github.com/idosal/AgentPolyfill`.
2. In Grok Bot, open **Connect apps**, search for `agentpolyfill-grok-bot`, and choose **Connect**. The Tasks settings are optional: left empty, Grok can use any public publisher you name.

For a team on a Teams or Enterprise plan, an admin can instead import the same repository as a team marketplace in the Grok Build dashboard under **Plugins & MCPs**, and choose **Refresh** there to pick up a new release. Its `.cursor-plugin/marketplace.json` lists this plugin and the optional Events Cloud add-on.

The three connectors start on the Bot's computer from the installed plugin, and Skills, Tasks, Server Cards and ARD work at once. Adding a server you found, and choosing how to get MCP Events, are the only other steps. The hosted Events Cloud add-on, `agentpolyfill-grok-bot-events-cloud`, is listed next to it if you want that option.

With the personal import, Grok installs a new release from the repository on its own. A Bot that was already running keeps the release it started with, and a new Bot uses the current one.

## Build

From the repository root:

```sh
node plugins/grok-bot/build.mjs
```
