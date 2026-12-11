---
description: What Skills, Tasks, Files, Server Cards, ARD and Apps do when they come with a plugin, where they keep their files, and how to turn them off.
---

# Polyfills that came with a plugin

A plugin you installed includes a copy of a polyfill from AgentPolyfill, an
independent open-source project. The copy lets your host use a feature of
that plugin's MCP servers, or look up servers on sites its author named.
It came with the plugin, in the version its author shipped. Removing the
plugin removes the copy. For Events, see [Events that came with a plugin](./bundled-events).

The copy checks which plugins are enabled. If several carry the same
polyfill, the newest copy normally serves them together. Plugin name breaks
a version tie. It can use the server addresses and credentials those plugins
declare, or the sites they list for discovery. Your personal servers stay
outside the copy. A plugin whose author chose to keep it separate uses its
own copy. In Copilot CLI, an extension that exits because another copy is
serving can show as **failed**. Its servers are available through the copy
that stayed on. The extension named `<plugin>-<family>-inventory` shows as
**failed** too once it has checked which plugins the session uses, and the
copy is working while `<plugin>-<family>` is running. If you install and enable the full polyfill, it takes over from
every copy of that family. The README beside the copy names the commands it
runs and the files it writes for your host.

## What the copy does

### Skills

Your agent can list skills from the plugin's MCP servers. Listing reads the
publisher's descriptions and file information. Some hosts put a short
description and instructions for loading the skill in their skill list.
To read the skill itself, the copy connects to its server, which can start
another process for a local server. In Pi, a server setting beginning with
`!` can run a shell command to get a header or environment value. A new or
changed skill goes through your host's approval, and files with published
digests are checked against them.
The listing never installs the skill's contents. In Muse Code, the Mac
reader shows the publisher and files and asks you to choose **Read once**.
If the dialog cannot open, the read ends.

### Tasks

Your agent can start a long-running tool on one of the plugin's servers
and return to its result in the same session. Starting it sends the server
the tool name and arguments. Codex, Copilot CLI, Hermes, OpenCode and Pi
show them for your approval before each start. Muse Code applies its tool
approval settings to `run_task`.

The copy can start a separate local server process or connect to the
plugin's remote server. Copies that poll a running task can notify your
session when it finishes or needs input. Codex uses `codex queue --resume`
and sends the notification to a different Codex app server if you set
`MCP_TASKS_CODEX_REMOTE`. A job that has already started can keep running on its server after you
turn the copy off.

### Files

Files lets a plugin's tools receive a local file or return a download. Before
each call, you see the server, tool and arguments, including the path, size and
type of each file to send. In Muse Code, type the phrase shown to approve the call.
The tool can then receive the files you approved or return downloads to save.
Your conversation gets the result and the paths of saved downloads. Files
leaves downloads on your computer without opening or running them.

### Server Cards

When you ask about a site on the author's list, the copy reads public pages,
catalogs and Server Cards on that origin. It sends no credentials, refuses
redirects and keeps no card cache. For a compatible server it shows the
host's own add command as text. It never connects to the advertised server
or adds it. You choose whether to run the command.

### ARD

Agentic Resource Discovery reads a listed site's public manifests, catalogs,
page links and Server Cards. Where the copy can also search registries, you
first turn it on for the plugin. Each search asks permission for its exact
words and up to three listed endpoints. Hermes can remember approval for
the same words, destinations and participating plugins. OpenCode's terminal
may show only the action name in the permission prompt. Results and referrals
come back as text. The copy never follows a referral or adds a server.

In Muse Code you can look up an origin the author listed. The author can
ask you to turn this copy on first. There is no registry search, so none
of your words go to a registry. As with Server Cards, a plugin whose author
listed no destinations contributes nothing to discovery.

### Apps

A tool from the plugin's server can show an interactive view. In Pi the
copy uses the connection that returned the tool result. Pi asks before
reading the app and shows its server and external destinations before
opening it. A local helper runs the view in headless Chrome with a temporary
profile. Messages, tool calls, context updates, links, clipboard writes and
downloads need approval. Approved downloads go to Downloads. The copy
includes the renderer, uses your Chrome or Chromium and never downloads a
browser. You can set `MCP_APPS_CLI_CHROME` to the browser executable.

On Claude Code, a plugin can carry Apps once the helper programs for its
version of `mcp-apps-cli` are released. The first eligible tool call starts
the helper for your platform. It uses a private Unix socket or Windows
loopback and can start a second local server process. The view can reach
sites its resource policy allows. Your tool permissions and the questions
for messages, links and downloads still apply. If there is no browser, you
can choose whether to download Chrome for Testing from Google. The bundled
helper has not been confirmed in a live Claude Code session.

## The question

Most copies start with the plugin. An author can have a copy ask once before
it starts. ARD requires that choice on the hosts where it can search. Choose
**Not now** to leave a copy off for this plugin or **Turn on** to enable it.
Where nobody can answer, a copy that needs a choice stays off. Turning it
on keeps the approvals for the individual actions above.

| Host | Where you see the choice |
| --- | --- |
| Claude Code | In the interactive terminal. |
| Codex | In a form on the first request that uses the copy in a turn you start. Display of the Tasks, ARD and Server Cards forms and the Files settings commands has not been confirmed in the live Codex interfaces. |
| Copilot CLI | In the terminal. Server Cards and ARD can ask in a form when Copilot lists the tools. The ARD startup form has not been confirmed in a live terminal. |
| Pi | In Pi's dialog for the package. |
| OpenCode | In the local terminal. The Files transfer dialog and the Tasks palette entry and review before a start have not been confirmed in a live terminal. |
| Hermes | In the picker in a local session that asks before approving actions. The automatic first-turn Server Cards question and the Files questions in Desktop have not been confirmed in a live session. |
| Antigravity | The interactive CLI offers an approval card. The App supplies a notice with the command to run. Display of the App notice, the ARD card and the Files transfer card has not been confirmed in a live session. The IDE has no plugin approval hooks. |
| Muse Code | A notice in the terminal gives the lines to type. The Files transfer confirmation and the Server Cards preference lines have not been confirmed in a live terminal. |

## Turn it off for one plugin

Use the installed plugin's name or ID for `<plugin>`. For `<family>`, use
`skills`, `tasks`, `files`, `cards`, `ard` or `apps` where your host has
that copy. **Server Cards uses `cards` in the controls and `server-cards` in
the installed folder.** Turning a plugin off also takes it out of a shared copy.

| Host | How to change your choice |
| --- | --- |
| Claude Code | Type `/<plugin>-<family> off` or `/<plugin>-<family> on` at the prompt. |
| Codex | From the installed folder containing this copy's README, run `node ./helper.js --choice off` and start a new session. Use `on` to enable it or `reset` for the author's default. Use the same Codex home as the enabled plugin. |
| Copilot CLI | From the copy's folder, run `node choice.mjs off`, `node choice.mjs on` or `node choice.mjs reset`. Restart open Copilot sessions. For Files or fallback Tasks opened with `--plugin-dir`, keep that session open while running the command. |
| Pi | Type `<family> preference <package>` and choose **Not now** or **Turn on**. Omit the package name to list the names Pi accepts. For Skills, use `/reload` to refresh the skill list. |
| OpenCode | In the local command palette, choose **Change Skills for**, **Change Tasks for**, **Change Files for**, **Change ARD for** or **Change Server Cards for** your plugin. Choose **Not now** or **Turn on**. |
| Hermes | In `hermes --tui`, type `/<plugin>-<family>` with no arguments and choose **Not now** or **Turn on**. For a plugin named `mcp`, use `/mcp--skills`, `/mcp--tasks` or `/mcp--files` for those families. |
| Antigravity | Run `node "$HOME/.gemini/config/plugins/<plugin>/lib/<folder>/server.mjs" --choice off`, using the folder named in the copy's README. Use `on` to enable it or `reset` to restore the default. Reopen the conversation. |
| Muse Code | Type `turn off <family> for <plugin>` or `turn on <family> for <plugin>` and open a new session. Type `<family> help` for plugin IDs and phrases. |

OpenCode also accepts a setting on the plugin's entry in the `plugins` list
of `opencode.json`. For example, `"options": {"cards": {"off": true}}` turns
off Server Cards. Use `skills`, `files`, `tasks` or `ard` in place of `cards`
for those families. To turn off every copy in the plugin, use
`"options": {"off": true}`. Keep the package name and its other options.

## Turn a family off everywhere

For Claude Code, Codex, Copilot CLI, Pi, OpenCode and Hermes, set the
variable for your family to `1` in the environment that starts the host.
For example, run `export MCP_TASKS_OFF=1` and start the host from that
terminal. Unset the variable and restart to use your saved choices again.

Antigravity and Muse Code read a settings file. In the table, look for the
named folder under `~/.gemini/agentpolyfill/` in Antigravity or
`~/.local/share/muse/plugins/data/` in Muse Code. In its `settings.json`,
set the key to the string `"1"`, keeping the other settings. For example,
`{"MCP_FILES_OFF":"1"}` turns off Files. Restart Antigravity or open a new
Muse session. Remove the key to restore your saved choices.

| Family | Variable or settings key | Set in the environment for | Antigravity folder | Muse Code folder |
| --- | --- | --- | --- | --- |
| Skills | `MCP_SKILLS_DISABLED` or `MCP_SKILLS_OFF` | Codex, Pi, OpenCode, Hermes | `mcp-skills/` | `mcp-skill-reference/` |
| Tasks | `MCP_TASKS_OFF` | Codex, Copilot CLI, Pi, OpenCode, Hermes | — | `mcp-task-monitor/` |
| Files | `MCP_FILES_OFF` | Codex, Copilot CLI, Pi, OpenCode, Hermes | `mcp-files/` | `mcp-files/` |
| Server Cards | `MCP_SERVER_CARDS_DISABLED` | Claude Code, Codex, Copilot CLI, Pi, OpenCode, Hermes | `mcp-server-cards/` | `mcp-server-cards/` |
| ARD | `ARD_DISCOVERY_DISABLED` | Claude Code, Codex, Copilot CLI, Pi, OpenCode, Hermes | `ard-discovery/` | `ard-discovery/` |
| Apps | `MCP_APPS_OFF` | Claude Code, Pi | — | — |

Claude Code also reads the Apps and Server Cards switches from the `env`
block in its settings. In Muse Code, Skills, Files, ARD and Server Cards
also take the same key in the `settings.json` of the declaring plugin's
own data folder.

## Where it lives

The copy and its README live inside the installed plugin. In the table,
`<folder>` is the family name in lowercase, including `server-cards` for
Server Cards. In a plugin made for several hosts, the folder can also carry
the host's name. Your choices, downloads and other saved data live outside it.

| Host | Copy inside the plugin | Where to find its state |
| --- | --- | --- |
| Claude Code | `vendor/<folder>/` | Under `~/.claude/plugins/`, `store/` holds choices, and `cards-claims/`, `ard-claims/` and `apps-claims/` coordinate copies. First questions for Server Cards and ARD leave markers in the plugin's data directory. Apps keeps saved views and layout in the serving plugin's store and browser files in `mcp-apps-cli/<renderer>/` in its data directory. |
| Codex | `lib/<folder>/` | In `~/.codex/`, `bundled-<family>/<plugin>@<marketplace>/` holds the choice and `<family>-claims/` coordinates copies. Use `cards` for Server Cards. Files keeps its log and downloads with that plugin. Skills keeps group approvals under `bundled-skills/` and puts listings under `~/.agents/skills/bundled-skills-…/`. Shared task handles and results live under `bundled-tasks/combined/threads/<session>/`. |
| Copilot CLI | `lib/<folder>/` | In `~/.copilot/`, `<family>-choices/` holds answers, `<family>-notices/` records notices and `<family>-claims/` and `<family>-locks/` coordinate copies. Use `cards` for Server Cards. Transfers and logs live under `bundled-files/`, and task records under `bundled-tasks/`. Files and Tasks also use their own `-start/` and `-mounts/` folders. |
| Pi | `vendor/<folder>/` | Under `~/.pi/agent/`, each family's choice is in `<name>-choices/<package hash>/choice`. The names are `mcp-skills`, `mcp-tasks-pi`, `mcp-files-pi`, `mcp-server-cards-pi`, `ard-discovery-pi` and `agentpolyfill-pi-apps`. Skills, Tasks and Files keep approvals, task records or downloads in `<name>/bundled/`. Pi keeps reviewed app context in the session. |
| OpenCode | `vendor/<folder>/` | Under `~/.local/share/opencode/mcp-<family>/bundled/`, `choices/<plugin hash>/answer` holds the choice. Use `cards` for Server Cards. Skills and Files use `owners/<plugin hash>/` for logs or downloads. Shared Tasks records live in `combined/<location hash>/threads/<session>/`. |
| Hermes | `mcp/lib/<folder>/` | The plugin's state under `~/.hermes/plugin-data/` holds its answer. Skills listings and approvals live under `~/.hermes/bundled-skills/<serving-plugin>/`, Files logs and downloads under `~/.hermes/bundled-files/<plugin>/`, and shared Tasks records under `~/.hermes/bundled-tasks/.combined/threads/`. |
| Antigravity | `lib/<folder>/` | The family's settings folder above contains `bundles/` for choices, approval tickets and claims. For Skills and Files, `owners/<plugin>/` inside it holds approvals or downloads and logs. Skills also puts short listings under `~/.gemini/config/skills/skills-copy-*/`. |
| Muse Code | `lib/<folder>/` | Under `~/.local/share/muse/`, each plugin keeps its choice and locks in `plugins/data/<plugin>/<name>/`. Use the Muse folder names in the settings table. Files keeps its downloads there. Shared Tasks handles live in `bundled-tasks/tasks.sqlite`. Copies coordinate in `<family>-claims/`, using `cards` for Server Cards. Skills puts listings under `skills/skills-copy-*` in Muse's configuration folder. |

A custom home moves the corresponding host folders. The names are
`CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `COPILOT_HOME`, `PI_CODING_AGENT_DIR`
and `HERMES_HOME`. OpenCode and Muse Code use `XDG_DATA_HOME` in place of
`~/.local/share`.

## What each host needs

| Host | Needs |
| --- | --- |
| Claude Code | Node 20 or later. Apps displays views in an interactive terminal with a Chromium browser. |
| Codex | Codex CLI on the host's PATH and Node 20 or later (20.3 or later for Files). Keep the plugin enabled when using its choice command. |
| Copilot CLI | Node 22.13 or later with SQLite for the controls. Files and Tasks need experimental mode to load their extensions. That mode runs server tasks itself, so the copy offers no Tasks tools unless you start Copilot with `MCP_TASKS_FALLBACK=1`. Windows operation for Files, Tasks and ARD has not been confirmed in a live session. |
| Pi | A Node build of Pi with its MCP extension enabled for the plugin's servers. Apps needs an interactive session and local Chrome or Chromium. |
| OpenCode | OpenCode 2.4 or later. The setup question and command palette need a local terminal. |
| Hermes | Hermes 0.23.6 or later to load the plugin collection. The helper needs Node on the gateway's PATH, version 20 or later for Skills, Server Cards and ARD, and 22 or later for Files and Tasks. To wake a session for Tasks, the serving plugin needs `allow_gateway_injection`. You can still start and check tasks without it. |
| Antigravity | Node 20 or later and the Antigravity CLI on the host's PATH. |
| Muse Code | Node 22.13 or later with SQLite. Approve the capabilities the plugin adds, including a command changed by an update, and open a new session. |

## Report a problem

A problem with what a plugin does with the polyfill belongs with that
plugin's author. Report a problem with the copy itself to
[AgentPolyfill](https://github.com/idosal/AgentPolyfill/issues), and a
security problem [in private](https://github.com/idosal/AgentPolyfill/security).
