# Muse Code and Grok Bot

Install the plugins you want in Muse Code and open a trusted session. In Grok Bot, Tasks uses an account-wide connector, Events uses a local watcher and a routine, and Server Cards and ARD share a discovery helper. The Skills companion is experimental.

For publisher bundles see [Cursor, Grok Build and Grok Bot](../site/guide/plugin-authors.md#cursor-grok-build-and-grok-bot). The local test plugin ran in Grok Build. Its tools were unavailable in Grok Bot even though the catalog showed it as connected. The standalone connectors below use a different installation path.

This guide covers Muse Code and Grok Bot. Muse Personal Agent was not tested. In both hosts, Tasks starts, checks and cancels allowlisted jobs. The Grok Tasks reader has an opt-in mode for jobs that ask a single-choice preference. Completion still requires a status check. The Grok Server Cards and ARD helper prepares connector details or a draft message; installing the connector is a separate step in Grok. ARD here means domain lookup only.

| Feature | Muse Code | Grok Bot |
| --- | --- | --- |
| Skills | Connect a compatible HTTP publisher in Muse. Its guides appear in the native skill list. A normal question selected the right guide from two, asked before the file was read and returned the guide’s unique answer. [Recorded run](media/demos/muse-grok/muse-skills.mp4) | A public publisher was discovered after Connect apps. The first prompt expired. On retry, approval released the guide and Grok returned its packing code. A separate reader login worked with Hugging Face. The fresh-chat test with only the Connect apps login failed before approval. [Public trial](media/demos/muse-grok/grok-skills-public-retry.mp4) |
| Tasks | Start an enabled job, keep its handle and check the result. Muse returned 85 from an independent FastMCP addition service. [Muse job](media/demos/muse-grok/muse-tasks.mp4) | The signed-in Bot returned the same total and the publisher’s job receipt. Each account-wide connector exposes the operations its owner allows. Completion requires a status check. [Addition job](media/demos/muse-grok/grok-tasks.mp4) · [Badge proof](https://github.com/idosal/AgentPolyfill/blob/media/docs/media/demos/muse-grok/grok-tasks-badge.mp4) · [Report export](https://github.com/idosal/AgentPolyfill/blob/media/docs/media/demos/muse-grok/grok-tasks-report.mp4) |
| Events | An approved watch started polling and woke an idle terminal. In the private-ticket trial the model ended without displaying the ticket number. The later fallback status was tested separately. Recurring watches also deliver notices on the next message. [Private watch trial](media/demos/muse-grok/muse-events-wake.mp4) | The local watcher delivered two protected test tickets to the configured routine, one before and one after restart, using one publisher login. The inbox records delivery and holds uncertain sends for review. [Live Bot notices](media/demos/muse-grok/grok-events.mp4) |
| Server Cards | Ask for a publisher’s connection address. Muse read Buildkite’s card and showed its endpoint. You review the command to add it. [Muse card lookup](media/demos/muse-grok/muse-cards.mp4) | The helper prepares a connector draft. The owner reviews and sends it. A signed-in installation was verified with a publisher receipt. [Local draft example](media/demos/muse-grok/grok-server-card-draft.mp4) |
| Agentic Resource Discovery (ARD) | Ask what a domain publishes. Muse found Buildkite’s server and distinguished it from the alternative ways to connect. [Muse directory lookup](media/demos/muse-grok/muse-ard.mp4) | The same helper can read a domain’s directory and prepare connection details. The recording uses a local directory fixture. [Local directory example](media/demos/muse-grok/grok-ard-draft.mp4) |

The recordings come from the November 27–December 1 host trials. Several combine excerpts of the real chat, CLI output or approval window. The two Grok draft examples show the local helper. The install steps below apply to the current checkout.

### Native publisher skills tested November 28, 2026

* A fresh Muse Code 1.4.25 profile connected to the public Hugging Face endpoint and listed 20 native skills. Repeating the same install kept one connection.
* For the natural-question comparison, the official Muse executable ran local Qwen 3.5 2B with the native-basic preset and 65,536-token context. A disposable publisher served public catalog metadata with synthetic file contents. The fixture supplied the approval decision. The new version read the intended guide and concurrency reference in four of five fresh sessions. The previous version read that pair in two of five. Twice the new version read the relevant reference and correctly advised using a unique output path. Once the model supplied an invalid selection and fetched neither file.
* Two trials asked about a queue setting the reference omitted. In both, the model read the right files and then attributed unsupported settings to them. File verification establishes what was loaded. Check advice that goes beyond the files against the relevant product documentation. [Gradio queue configuration](https://github.com/gradio-app/gradio/blob/main/guides/04_additional-features/01_queuing.md)
* A follow-up about output filenames reused the conversation with zero additional publisher reads. A separate decline produced one request for approval and zero file reads. The model told the user it had continued without the guide.
* In a separate disposable Muse session, a scripted model exercised the native installation path. Muse opened an exported skill and its selected reference after the publisher stopped. The session had zero custom MCP tools.
* In a fresh Muse profile the general plugin was installed first. An ordinary `muse mcp add` connected an independent two-skill print publisher. On the first question, Muse opened the print skill, requested approval, and returned the unique code in its verified guide. A separate profile listed 20 public Hugging Face skills alongside both print-publisher entries. The original Hugging Face recording shows approval and a live reference read.
* One registration request saved two native entries in the signed-in agentpolyfill Grok Bot. The question named neither skill. Grok reported opening the print entry on the first question. The fixture initially returned a malformed MCP response, so Grok withheld the answer. After correcting the fixture, the same question reused the opened entry, showed the owner dialog and returned the exact private-to-the-fixture code. The wire log recorded one file request on each approved attempt and zero delivery-guide requests. Both entries and the connector were removed. This verifies a selection and a successful retry across two turns. The earlier Hugging Face native test explicitly asked about saved skills.
* The separate Grok connector-installation draft was opened, reviewed and sent in the real Bot. A receipt from the newly installed endpoint verified that the connection worked.

### Grok Bot first-question check on November 29, 2026

In a fresh `agentpolyfill` conversation, the owner had installed the general reader and added Copperwick Workshop through **Connect apps**. The publisher offered two skills. A question about a cracked telescope lens named neither. Grok chose the lens storage guide and the Mac showed the publisher address, file and size. The dialog expired and the publisher returned zero file contents. Grok explained why it could not give the inventory mark.

The same packaged reader resolved Hugging Face’s verified connector manifest to `https://huggingface.co/mcp?login`. That endpoint required authorization. The separate public endpoint listed 20 guides. This check used recorded connector metadata as input and made real requests to the marketplace and publisher.

### What passed on November 27, 2026

- **Discovery.** The installed plugins fetched Buildkite’s live directory and Server Card in Muse Code 1.4.25-R9361.1 on Apple silicon. Both Grok helper modes produced the connector fields locally. The first new Muse run counted several URLs as separate servers. The revised ARD tool puts the server count first. In the fresh recording, the agent reported one Buildkite server and listed its connection options. In a separate Cards run the model retrieved the correct primary address and incorrectly described the direct endpoint as read-only. The guide now tells the model to report permissions only when the publisher explicitly documents them for that address. Review the card and publisher’s sign-in documentation when deciding what access to grant. Tests also cover a listing discoverable only through ARD.
- **Skills in Muse.** We installed the general plugin in a fresh Muse Code 1.4.25 profile and asked which decorator gives a Gradio function GPU time on a Hugging Face ZeroGPU Space. Muse listed the guides and chose ZeroGPU. The Mac prompt named the guide, its publisher and its size. After one approved click, the reader returned the verified text and Muse answered `@spaces.GPU`. When we let the prompt expire in another run, the reader withheld the text and the model still guessed the decorator. A correct chat answer alone cannot prove a read. A second, locally hosted publisher also passed a reader test.
- **Skills in Grok Bot.** In the signed-in `agentpolyfill` chat, the general connector listed 20 Hugging Face guides and Grok chose ZeroGPU. The first read timed out, and Grok reported that it could not answer from the guide. After the temporary connector was reinstalled, Grok reported a connection change and asked us to repeat the question. On that next turn, Grok requested the same guide. At the user's direction, AppleScript clicked **Read once** on the matching Mac dialog. The connector returned 17,357 bytes of verified instructions and Grok answered “Put `@spaces.GPU` on it, after `import spaces`.” Discovery and the approved read were observed on separate turns in the same conversation. We then removed the account-wide connector. Grok's own chat approval form had immediately declined in the earlier test. The working approval is on the connector owner's Mac.
- **Events.** The foreground Muse run received a new ticket titled “Pineapple notebook” from a local test publisher and reported that title. The model tried incorrect event names in some runs and once claimed a ticket after a timeout. The verified run contains a successful wait result with the exact title. A separate scripted run confirmed background wake in the same terminal. The ordinary model has missed the background attachment step. In the earlier signed-in Grok run, a public Hacker News event started one routine that posted a receipt. The packaged watcher’s one-attempt behavior was checked locally.
- **Tasks.** In a disposable Muse profile, the ordinary local Qwen model started a job, kept the handle, checked the independent FastMCP 4.2.6 server and displayed 85. The server returned “37 + 48 = 85”. The packaged Muse and remote Grok interfaces also passed a repeatable test against that server. Cancellation and invalid handles were exercised separately. In Grok Bot 1.3.0 we installed the packaged connector and asked the signed-in test Bot to add 37 and 48 and return the job receipt. It replied **85** and **AP-8C50EC**. The independent publisher generated that receipt and allowed one job. We uninstalled the temporary connector and verified the installed count returned from eleven to ten.

The Muse recordings used local Qwen 3.5 2B, a standing instruction to use the relevant service, disabled shell and writes, and preapproved test tools. The Skills reader separately asked for permission to load the selected guide. The Grok Skills and Tasks tests ran in the signed-in Bot’s ordinary chat. The tests demonstrate the listed flows with those settings. The Cards and ARD conformance reports document their supported rules and omissions. Each other integration covers the subset described below.

## Install in Muse

### Install by name from a checkout

From the repository root, add the catalog once. For example, to add Skills and Events:

```sh
muse plugins marketplace add agent-polyfill "$PWD/muse-marketplace.json"
muse plugins install mcp-skill-reference@agent-polyfill
muse plugins approve mcp-skill-reference
muse plugins install mcp-event-monitor@agent-polyfill
muse plugins approve mcp-event-monitor
```

The other three install names are `ard-discovery`, `mcp-server-cards`, and `mcp-task-monitor`. Each entry pins its package digest. The local ZIP kit uses the installer below.

### Install from the ZIP kit

Use Node 22.18 or newer and Muse Code. To install and approve all five reviewed local plugins in one command, run

```sh
node tools/muse-grok/install-muse.mjs all --approve
```

Keep the extracted kit in a stable folder. To update, unpack the new kit over that folder and run the installer again. It asks Muse to refresh the existing packages and checks every selected plugin for source conflicts before changing any of them.

For a smaller install, replace `all` with a space-separated list such as `skills cards`. Omit `--approve` to review them before activation.

These paths work from the repository root. Install only the features you want. After reviewing each plugin, approve its MCP server and start a new trusted session.

| Feature | Local install | Approval |
| --- | --- | --- |
| Server Cards | `muse plugins install "$PWD/polyfills/server-cards/codex/plugin"` | `muse plugins approve mcp-server-cards` |
| ARD | `muse plugins install "$PWD/polyfills/ard/codex/plugin"` | `muse plugins approve ard-discovery` |
| Skills | `muse plugins install "$PWD/polyfills/skills/muse/plugin"` | `muse plugins approve mcp-skill-reference` |
| Events | `muse plugins install "$PWD/polyfills/events/muse/plugin"` | `muse plugins approve mcp-event-monitor` |
| Tasks | `muse plugins install "$PWD/polyfills/tasks/muse/plugin"` | `muse plugins approve mcp-task-monitor` |

Muse starts the bundled processes with the session. Disable a plugin with `muse plugins disable <id>`, or remove it and its data with `muse plugins remove <id> --delete-data`. A server added separately with `muse mcp add` has its own removal command.

On November 28, a fresh install in Muse Code 1.4.25 listed 20 Hugging Face guides, including ZeroGPU, through Muse’s own skill inventory. Packaged reader tests verified that a new session cannot reuse a previous session’s approval and that unlisted or changed files are refused.

In the November 28 local marketplace check, Muse Code 1.4.25 installed all five plugins by name. With a selected Hugging Face connection and the catalog populated before the first turn, local Qwen 3.5 2B used the discovery tool and returned `huggingface-zerogpu` and `skill://huggingface-zerogpu/SKILL.md` on a listing-only question. The listing-only run left the guide closed. When asked how two Gradio listeners should share a queue, the same model used repository search in one run and guessed settings after an unsuccessful read in another. The supporting-file reader passed its integration tests. That earlier run did not establish a reference-grounded answer. The native publisher trials above tested the newer version using synthetic file contents. In a separate official Muse session with a scripted model and a local ticket publisher, two successive messages received distinct recurring notices and the third received none.

### Publishers and skill approval

Install the general plugin once on the Mac where you use Muse. Review the plugin before approving it.

```sh
node tools/muse-grok/install-muse.mjs skills --approve
```

Connect each publisher the usual way. For example, if Hugging Face is new to this Muse profile, run:

```sh
muse mcp add huggingface --url https://huggingface.co/mcp
```

Start a new trusted session. At startup the plugin checks enabled user connections for the Skills extension and adds eligible guides to Muse’s native skill list. Ask your question normally. Nothing further is required for each skill. On upgrades a previously saved selection still applies. Run `node tools/muse-grok/select-muse-sources.mjs skills --auto` once to follow all supported user connections. To restrict discovery again, use the same command with existing connection names.

Muse selects a `SKILL.md` entry with its built-in skill reader. The entry lists the publisher URI and available supporting files. A hook recognizes the successful native read and gives that selection a two-minute, single-use receipt. The shared file reader accepts that receipt and one optional reference. It asks before fetching file contents, rechecks the manifest and verifies the bytes. Publisher instructions enter through a tool result. The hook sends only a locally generated selection receipt. A receipt alone grants no access to file contents. A declined request reads zero files. When the user explicitly asks to use already-open material, the prompt hook can close the live reader for that turn. A matching reference filename can suggest which file to request. The dialog names the actual files. Selecting another file later requires another read.

Try “Two users of my Hugging Face ZeroGPU app sometimes get each other’s output image. Both requests write output.png. How should I fix this?” The concurrency reference describes unique output paths. A different question about sharing a Gradio queue requires the same `concurrency_id` on the two listeners. The ZeroGPU concurrency reference omits this setting. A chat answer alone cannot establish which files were used. [Gradio queueing](https://github.com/gradio-app/gradio/blob/main/guides/04_additional-features/01_queuing.md)

The reader supports up to 100 native entries with published file sizes and SHA-256 digests. Supported connections include Streamable HTTP and line-delimited stdio with ordinary user settings. The plugin opens its own connection, so a stdio publisher must permit another process. The reader skips user connections that a project overrides. Project-only and plugin-provided servers, Muse-managed OAuth, environment-variable credentials, and enterprise-managed profiles are outside the verified path. Dynamic manifests provide no digest to check. Changing, removing or disabling a user connection takes effect in a new session. To remove generated entries, run `node tools/muse-grok/select-muse-sources.mjs skills --clear` before uninstalling. Publishers explicitly configured in `sources.json` have their own lifecycle.

### Native Grok skills

**New public publishers.** With the general skill installed, the real Bot chose the museum’s sundial guide on its first question after the publisher was connected normally. The temporary reader had zero manually configured sources. The first approval expired. One approved retry fetched exactly one file and returned the publisher’s packing code. On a separate ceramics test the Bot missed the new catalog on its first question. Grok closed its notification stream before the museum was connected. The publisher’s two skills were available through the reader, with zero individual native library entries imported. The general Mac observer has local tests. The hosted trial used the installed, test-name-limited helper. [Setup and limitations](../polyfills/skills/grok-bot/README.md)

**Earlier Mac discovery experiment.** In Grok Bot 1.3.0, the test helper noticed a newly connected publisher, opened its saved details and passed its public URL to the running reader. The general skill was already installed. On the first ordinary question Grok reported that the connector had changed and asked for another turn. On the second ordinary question it reported saving two native skill entries and opening the archive guide. The connector Mac displayed the archive file and **Read once**. The dialog expired with zero file requests at the publisher. The helper recognizes the disposable test connectors while Grok is in the foreground. Authenticated publishers and general distribution need separate verification. [Helper and regression checks](../tools/muse-grok/test-support/grok-mac/README.md)

Grok documents tools on connected apps and a separate native skill library. We have yet to find a public plugin interface that uses the connection’s existing authorization for Skills requests and makes the resulting entries available to the native skill loader. [Grok connected apps](https://docs.x.ai/grok-bot/computer-and-apps) · [Grok skills](https://docs.x.ai/grok-bot/skills-routines-and-automations)

**Manual import experiment.** The following commands reproduce the earlier, per-publisher experiment. They require a separate message to save metadata in Grok’s shared library. The Hugging Face recording used an explicit request about saved skills. In the two-entry print-shop test the Bot reported selecting the relevant native entry on an ordinary question after registration.

Use the source label and endpoint from the owner connector configuration. For example, save this as `skills.json`:

```json
{"sources":{"huggingface":"https://huggingface.co/mcp"},"askBeforeReading":true}
```

**For a live publisher**, run the owner-approved reader described under “Set up Grok Bot.” Connect it once in Grok. Generate a draft using the connector name as it appears in Grok, the target Bot ID, and the same configuration you gave the reader.

```sh
node polyfills/skills/muse/plugin/dist/server.mjs --grok-install-draft BOT_UUID --connector "Publisher Skills" --source huggingface --config skills.json
```

Review the names and open the returned link. Press Send to have the Bot register the catalog. One request covers up to 100 eligible, digest-backed top-level entries and 100 KB of metadata. Registration requires the owner-approved reader. The reader checks the catalog ID again during registration. A changed list requires a fresh review. Names and descriptions are visible to other Bots on the account. The instruction files stay at the publisher until the owner approves a read on the connector Mac. Grok chooses among its saved skills when answering an ordinary question. Registration includes a standing request to use matching native skills first. Test results below describe that setup in the same conversation.

This native library import needs one registration step for each publisher. To pick up new skills generate a fresh draft. A conflicting existing entry needs owner review. Remove retired entries in Grok’s private Skills library. Removing the connector alone leaves the native entries in the library.

**To distribute the actual skill**, explicitly choose the guide and any one supporting reference. The command fetches and verifies these files and writes a private team ZIP. Review it before uploading. The snapshot contains the guide body with native name and description fields, and at most the one selected text reference. Check that the skill works with those files alone. A guide that depends on additional files, scripts, or its publisher’s services needs those dependencies separately. The included files become available to the people who install the skill. This mode requires the publisher’s permission to redistribute its material. Once installed, Grok uses the native skill without a connector or a Mac. Updating it requires another export and upload. Approval occurs at export.

```sh
python3 tools/muse-grok/package.py zerogpu.zip --grok-skills-config skills.json --source huggingface --snapshot-skill skill://huggingface-zerogpu/SKILL.md --reference references/concurrency.md
```

**Use the same downloaded skill in Muse with no plugin.** Unzip the snapshot into a permanent folder you own. Run `muse skills install /absolute/path/to/unpacked/skills/SKILL_FOLDER --scope user` and start a new session. Muse opens the installed `SKILL.md` itself. The selected supporting file sits alongside it. The authorization decision happens when you choose to download and install the snapshot. Update it by inspecting and installing a fresh export. Use the live publisher plugin if you want approval at read time.

The optional metadata-only ZIP export is also available for manual distribution. Its native entries use the owner's connector for live reads. The automated registration above uses Grok’s private library.

### Watch an event

**Recurring notices.** Without a selection file the plugin checks every eligible Muse user connection for MCP Events. A named selection restricts discovery to those connections. An empty selection disables discovery.

```sh
node tools/muse-grok/select-muse-sources.mjs events tickets
```

`--auto` removes the selection file. `--clear` saves an empty selection. Approve the Events plugin, including its prompt hook, then open a new trusted session. Ask “Keep watching tickets for new tickets and tell me when I next message you.” Muse shows the server, event type and filters, then gives you a short phrase such as `watch tickets ticket.created 4821`. Type the phrase shown in your session. One confirmation starts the subscription. Later messages in that session carry a notice with the number of arrivals and handles for reading details. Closing Muse stops the helper. Reopening that session resumes its saved watch. Catch-up depends on the publisher’s event history. Ask Muse to stop the watch and confirm the stop.

**Immediate alert or short wait.** Events defaults to the public AgentPolyfill feed. Ask “Watch the publicFeed source for the next hn.story and tell me when it arrives.” To use another source, put the same `sources` object in `plugins/data/mcp-event-monitor/sources.json`. Sources must advertise the Events extension and polling. This release supports event types that can be polled with empty arguments.

The plugin prepares a private loopback WebSocket address. The agent opens it with Muse’s native `monitor` tool. For a protected watch, polling starts once the user confirms the prompt and Muse attaches the monitor. A fixed wake message tells the agent to read the inbox. Publisher text is delivered only by the inbox tool. One watch can deliver one event within ten minutes. Stopping the watch or closing the session releases it. For a short wait, ask “Wait here for the next hn.story from publicFeed.” The wait_for_event tool makes one call, waits up to 30 seconds and returns the event, a timeout, or a stop receipt. A timeout ends the watch. Only one wait or background watch can be active. For a background alert use an interactive Muse session with its native monitor available. A preset that omits the monitor can prepare a watch but cannot attach it. [Muse plugin commands and approvals](https://meta-models.github.io/muse-code-sdk/1.4/guides/plugins/concepts/mcp-servers/) · [Events authorization](https://modelcontextprotocol.io/seps/3415-events-extension#authorization)

### Sign in to a private Events publisher on macOS

Run these commands from the extracted kit on the Mac that runs the watchers. Use Node 22.18 or newer. Replace the example URL with the publisher’s MCP endpoint.

```sh
login=polyfills/skills/grok-bot/owner-login
npm ci --ignore-scripts --prefix "$login"
node "$login/events.mjs" connect tickets https://tickets.example/mcp
node "$login/events.mjs" allow tickets muse
```

Before the browser opens, setup shows the requesting client and its public ID, the exact publisher and issuer addresses, each requested scope, and where the login will be stored. Both destinations start disabled. The browser then opens the publisher’s consent page. If setup is interrupted, run `disconnect tickets` before retrying. One consent saves access and refresh credentials in macOS Keychain. An owner-only file keeps the endpoint, approved scopes, login identifier and enabled destinations. The publisher must support MCP Events and OAuth with S256 and an exact HTTPS resource. The setup supports dynamic client registration or an existing public native client with `--client-id ID`. Use `--scope SCOPE` for each required scope when the publisher leaves the scope unspecified, and `--issuer URL` to choose among multiple advertised issuers. Issuers with credential endpoints on a different origin need an additional integration. Grok Connect apps and Muse keep their own logins.

**Muse.** Open a fresh trusted session with the Events plugin approved. Ask “Tell me when my next ticket arrives.” The plugin can wait for one ticket, attach Muse’s terminal monitor for one alert, or collect recurring notices for the next message. For each private watch, Muse displays the publisher, event and a confirmation phrase. For an immediate alert, Muse connects its terminal monitor before displaying the phrase. Type the phrase in that conversation. The connected listener checks the approval and starts polling on its own. After the ticket arrives, the listener keeps the connection open until Muse reads the notice or the watch expires. Muse can batch the wake if the agent omits the immediate-wake setting. If the agent ends the wake turn without reading the ticket, the plugin asks it to read once more. If the notice is still unread, the plugin can show the event name and publisher in the terminal status line. Keep the terminal open for the alert. Muse 1.4.25 applies its shell-execution policy to the native monitor even in WebSocket mode. A session launched with `--disable-shell` cannot attach it. The short wait and terminal monitor need an event that supports polling with empty arguments. Recurring watches can also use push or a configured webhook receiver. Existing managed-policy restrictions apply.

**Grok Bot.** The watcher runs on the owner’s machine. Its publisher login and grant for a particular routine are owner operations. A reply in the Bot’s chat cannot grant the watcher access. Set up the webhook-only routine and the watcher’s private `routine.json` using the Events instructions below. On the same Mac, allow that specific destination:

```sh
node "$login/events.mjs" allow tickets grok
node polyfills/events/grok-bot/dist/watch.mjs list tickets
```

Use a name returned by `list` in the watcher’s `config.json`. For example:

```json
{"servers": {}, "watches": [{"server": "tickets", "event": "ticket.created"}]}
```

Start or restart the watcher with `node polyfills/events/grok-bot/dist/watch.mjs follow`. It runs on your Mac, reads events under the saved publisher login and sends the configured summary or batch reference to your Grok routine. With a custom profile, set the same `GROK_EVENTS_HOME` for both commands. A different routine URL needs its own destination approval. A replacement account for an established Grok source needs a fresh source name.

**Turn access off.** Use `node "$login/events.mjs" disable tickets muse` or `disable tickets grok` to stop delivery to one destination. Use `disconnect tickets` to disable both and delete the saved Keychain entry. A new sign-in receives a new identifier, so a saved watch cannot follow a replacement account. Disable takes effect when the adapter next checks access, including before sending queued event data. Previously delivered messages and the Mac owner's retained local history keep their normal retention periods. Disconnect also requests revocation of the saved refresh and access tokens using the issuer’s approved HTTPS endpoint and compatible client authentication. Setup reports each provider response separately from local removal. If revocation is unavailable or unconfirmed, remove AgentPolyfill Events on the publisher’s connected-apps page. The publisher controls when revocation takes effect.

### Run a task

Tasks starts with an empty allowlist. Put your configuration in `plugins/data/mcp-task-monitor/sources.json`. For a disposable example, start the repository’s read-only fixture and use its printed port in the configuration.

```sh
portfile="$(mktemp)"
node polyfills/tasks/codex/test/fixture-tasks-server.mjs --http "$portfile" &
fixture_pid=$!
while [ ! -s "$portfile" ] && kill -0 "$fixture_pid" 2>/dev/null; do sleep 0.1; done
cat "$portfile"
```

```json
{
  "sources": { "demo": "http://127.0.0.1:PORT/mcp" },
  "tools": { "demo": ["slow", "echo", "long"] }
}
```

A fresh session exposes each enabled job with its publisher’s input schema when startup discovery succeeds. Generic start and status tools remain available. Ask it to run the demo’s `slow` job with text `Blue lantern` and check the result. Stop the fixture afterward with `kill "$fixture_pid"`. The connector verifies the upstream Tasks extension on protocol revision 2026-07-28 or later. An allowlist grants access to the chosen tool’s argument surface. Choose public or genuinely read-only jobs appropriate for everyone with access to the connector.

Handles last for this process. While a job runs, its handle follows the publisher’s TTL. If the publisher sets none, the handle works until 7 days after the last check that reached the publisher. A finished result is kept for at most ten minutes. The process keeps up to 64 handles. When all are taken, a new job replaces the one left unchecked the longest, if that is over an hour; the replaced job continues at its publisher. If every handle was checked within the hour, the new job is refused. Polling honors the publisher’s suggested interval. A publisher can return an immediate result or require input. By default the adapter reports that input is needed and offers cancellation. For single-choice preferences in Grok, see the option below. Restarting the process ends access to its handles. [Tasks extension](https://tasks.extensions.modelcontextprotocol.io/seps/2663-tasks-extension)

**Read a specific reference in Muse.** Ask a normal question in a fresh trusted session. Muse sees the selected publishers’ native skills. A local hint can point the model to a matching name. When Muse opens that entry, it sees the available filenames. One shared reader accepts the native selection and a file number. Zero requests the main guide alone. Choosing a supporting file requests it together with the guide in a single Mac dialog. Accepting reads and verifies the selected files. Declining reads neither. The same skill can prompt once per turn. On follow-ups the agent can use files already in the conversation. The model decides whether to open a skill and which file to request.

### Save a file (experimental)

The Files plugin saves a file an MCP tool returns, outside the conversation. It implements a draft MCP extension. Install it with `muse plugins install mcp-files@agent-polyfill` followed by `muse plugins approve mcp-files`. In the kit, `node tools/muse-grok/install-muse.mjs files --approve` installs Files alone. Use `all files --approve` for all six plugins. With no selection file it checks every eligible Muse user connection. `node tools/muse-grok/select-muse-sources.mjs files NAME` restricts it to the named connections. `--clear` selects none and `--auto` restores automatic discovery. Muse can’t put a plugin’s question to you, so you approve each call by typing the phrase it shows. [Setup, settings and limits](../polyfills/files/muse/README.md)

## Set up Grok Bot

The [AgentPolyfill plugin](../plugins/grok-bot) installs Skills, Tasks, Server Cards and ARD in one step and offers MCP Events when asked. The setups below configure each piece by hand, for a self-hosted service or a team distribution.

**Server Cards and ARD.** From the repository root run the standalone helper. It sends read-only discovery requests and prints the destination, header fields and OAuth information. Use `--server` to choose between multiple entries. Add `--ard` for an ARD lookup. The private team skill tells Grok to offer matching servers and listed public values as chat choices. Skipping ends discovery. Selecting an option prepares connection details. The owner can then review and send a credential-free install draft, or save the connector in **Connect apps**. ARD supports domain lookup only.

```sh
node polyfills/server-cards/grok-bot/skills/server-card-connector/scripts/card-to-connector.mjs buildkite.com --ard
```

For team distribution, build a ZIP with `python3 tools/muse-grok/package.py server-card-connector.zip`. Review the ZIP before uploading it to a private team. It contains the discovery skill, its Node helper, a manifest and the project license. Availability of bundled scripts on the Bot computer depends on the host. The local helper works independently. The account owner enters any secrets directly in Grok’s connector form.

**Skills and Tasks.** The executable bundled with each Muse plugin also serves remote HTTP for a single operator. Point it at an operator-owned sources file. For Skills, Hugging Face is the default catalog. The example below enables the per-guide prompt on the Mac running the connector. For unattended top-level reads, omit `--owner-approval`, set `askBeforeReading` to `false` in the connector’s JSON configuration and include only publishers you trust for all Bots on the account. Nested reads are still refused. For the per-guide prompt, someone must be present at that signed-in Mac. Other chat participants depend on that person to approve the read. A Tasks file must include an allowlist. Use a long random token private to this service. Start the chosen service once on your server. For example, with the token provided through your service manager’s secret store, run

```sh
PORT=8787 node polyfills/skills/muse/plugin/dist/server.mjs --http --owner-approval --config /absolute/path/skills.json
PORT=8788 node polyfills/tasks/muse/plugin/dist/server.mjs --http --config /absolute/path/tasks.json
```

Run each process separately. Both require `AGENTPOLYFILL_TOKEN` in their environment. Put HTTPS in front of their loopback listeners. In Grok choose **Connect apps → Add a custom connector → Remote HTTPS**, enter the published HTTPS URL ending in `/mcp`, and add the `Authorization` header with value `Bearer <your service token>`. Each service is one account-wide connection. A separate token and process per account keeps task handles and access separate. Stop the service and remove the connector to uninstall. This checkout provides the server software. Hosting and TLS are the operator’s responsibility. [Grok connectors](https://docs.x.ai/grok-bot/computer-and-apps)

**Draft a credential-free connector installation.** For a Server Card or ARD discovery, add `--draft-for BOT_UUID` to the discovery command. The helper prints the exact proposed message and a link that opens it in the named Bot. Open a chat with an empty message box, review the endpoint, and choose Send. For Tasks, stage the verified kit on the Bot computer first, then prepare its command with:

```sh
node tools/muse-grok/grok-draft.ts tasks BOT_UUID /usr/local/bin/node /absolute/path/agentpolyfill-hosts/polyfills/tasks/muse/plugin/dist/server.mjs https://publisher.example/mcp add_numbers
```

Sending the draft asks the Bot to install an account-wide connector. It contains only the intended configuration. The owner reviews it before sending. The helper declines draft generation for cards with headers, OAuth or URL secrets. Enter those directly in the connector form. Manual installation produced signed-in receipts in RC1. A later signed-in test sent the installation draft and verified the connection using its publisher receipt. [Grok draft links](https://docs.x.ai/grok-bot/deep-links) · [Grok connector setup](https://docs.x.ai/grok-bot/computer-and-apps)

**Run Tasks on the Grok computer.** For a public publisher that requires no credentials, extract the release ZIP once on the Bot’s computer, in a stable folder readable by the connector. Use Node 22.18 or later there. Open **Connect apps → Add a custom connector → Command**. Use the absolute path to Node as the command. Supply these five arguments separately, substituting the real path, publisher URL and tool name.

```text
/absolute/path/agentpolyfill-hosts/polyfills/tasks/muse/plugin/dist/server.mjs
--publisher
https://your-publisher.example/mcp
--allow-tool
your_read_only_tool
```

Choose a tool whose operation you have reviewed. The allowlist limits which job can start. Its publisher still determines what that job does. For approval on every start, set **Needs approval** on `run_task` and each named job tool that starts that job. To review cancellation, set it on `cancel_task`. The connector can check or cancel jobs it started. Each connector is available account-wide. Open a fresh conversation after saving and ask for a job and its receipt. An outstanding handle belongs to the running process and expires if Grok replaces that process. Remove the connector before removing the extracted folder. This setup requires Grok to retain the folder and reuse the process across job calls. The earlier Grok receipt documented above used Remote HTTPS.

**Let a running job ask for a preference in Grok.** Add `--chat-choices` to the Tasks command above or to the remote reader's startup arguments. Use a dedicated allowlist of jobs whose answers are ordinary preferences, such as a color or export format. In Connect apps, open the connector’s tool permissions and set **Reply to task choice → Needs approval** to review each answer before it is sent.

When the job pauses, the reader gives Grok the publisher’s question and option labels. Grok can show them as buttons in the conversation. After you choose one, Grok calls the reader to forward your selection. The reader checks the question again and sends the original value to the same running job. For example, **Spreadsheet (CSV)** can be displayed in chat while the publisher receives `csv`. No publisher-specific reply tool is needed. If you deny **Reply to task choice**, the publisher receives no answer and the job can stay pending until its own timeout. Cancelling the job is a separate operation.

This mode accepts one required string field per form, with `enum`, `enum` plus `enumNames`, or titled `oneOf` constants. Up to 12 distinct, single-line labels are supported. The limits are 500 characters for the question, 128 for the field, label and value, and 64 submissions per job. Other input shapes stay pending. A changed question needs a fresh selection. If the network loses an acknowledgement, check the job’s status. The reader holds the attempted answer against replay.

Grok controls how it displays the question and passes the selected label back through a tool call. The publisher gets a task answer without proof of who clicked. Keep security approvals, account changes and sensitive inputs on a trusted confirmation surface. Native MCP forms and ordinary tool calls outside a running task use separate paths.

On December 1, 2026, the signed-in `agentpolyfill` Bot on Grok Bot 1.4.0 ran two synthetic jobs through one Remote HTTPS connector. An unchanged Node test publisher asked for badge ink. Grok displayed Blue and Green, asked permission to forward Blue, and returned the publisher’s receipt `1db3f5808c`. A second publisher used FastMCP 4.2.6 with a test report tool. Grok displayed Portable document (PDF) and Spreadsheet (CSV), asked permission to forward the spreadsheet choice, and returned “Report ready in csv format.” The report fixture returns a status message. Both selections were made in the chat. The packaged reader also passed the FastMCP report test over stdio. Watch the [badge proof (24 seconds)](https://github.com/idosal/AgentPolyfill/blob/media/docs/media/demos/muse-grok/grok-tasks-badge.mp4) and [report export (24 seconds)](https://github.com/idosal/AgentPolyfill/blob/media/docs/media/demos/muse-grok/grok-tasks-report.mp4).

**Approve a public skill in Grok.** Set **Read public skill → Needs approval** in the Skills connector and enable the matching option in the Connected Guides companion. Only anonymous public publishers observed in Connect apps use this path. A dedicated public reader also supports the `--grok-chat-approval` option. In the signed-in agentpolyfill Bot, a synthetic publisher offered two guides. Grok chose camera returns, the owner declined the first permission card, and the publisher saw zero file reads. On retry, one approved call read only the camera guide and Grok returned its unique cabinet code. The first turn also had a preliminary chat question. The retry went directly to the permission card after the reader instructions were clarified. This check used a dedicated publisher configuration. [Watch the live denial and saved approval](https://github.com/idosal/AgentPolyfill/blob/media/docs/media/demos/muse-grok/grok-skills-in-chat.mp4). See the [setup and scope](../polyfills/skills/grok-bot/README.md#run-a-dedicated-public-reader).

**Events.** Set up one webhook-only routine and a private watcher profile from the [Grok Events setup guide](../polyfills/events/grok-bot/README.md). Run the watcher on your machine. Use the same profile for a single alert and for recurring alerts.

```sh
node polyfills/events/grok-bot/dist/watch.mjs once
node polyfills/events/grok-bot/dist/watch.mjs follow
```

Run `once` first, trigger an event, and verify the reply in the Bot. Choose `follow` when you want continued alerts. The Bot receives the watch and ticket identifiers in its webhook. You can opt a watch into sending a short title. Uncertain deliveries stay held for review. On November 28, the signed-in `agentpolyfill` Bot received two separate alerts from the packaged local watcher. It reported `AP-924A2B` and `AP-66B1AB`, each with the expected source and watch. The tickets came from a local MCP test publisher. [Grok webhook routines](https://docs.x.ai/grok-bot/skills-routines-and-automations#webhooks)

## Security and verification

The ZIP includes the bundled software for five host integrations. Use a dedicated operating-system account for a watcher or hosted connector that handles private publisher data. The approved operator selects the publishers, any local commands and the allowed Tasks tools. Each Grok HTTP connector uses one operator identity across the Bots that can access it. Treat the routine URL and key as credentials. For publisher HTTP connections, these adapters accept HTTPS and local loopback HTTP; inline credentials, queries and fragments are rejected. Publisher guidance and event text remain external content even when their origin or digest has been verified.

Bounded TLA+ models checked with pinned Everystate cover native skill selection and one-use reads, skill-file consent, recurring watch confirmation, routine delivery, task handles, discovery handoffs, publisher recovery and private watch authorization. The CI runner also requires the expected invariant to fail when each modeled safeguard is removed. See [the model assumptions, implementation checks and reproduction command](../tools/muse-grok/model/README.md).

## Verify the checkout

Bundled executables run without dependency installation. For development, install the pinned dependencies with `npm ci` in `polyfills/skills/codex`, `polyfills/{skills,tasks,events}/core` (each separately), and `polyfills/events/{codex,muse,grok-bot}` (each separately). Rebuild with `node tools/muse-grok/build.mjs` and check with `node tools/muse-grok/build.mjs --check`. Type-check the adapters with `polyfills/skills/codex/node_modules/.bin/tsc -p tools/muse-grok`. Run `node --test tools/muse-grok/integration.test.mjs` for source identity, content integrity, nested-read refusal, Tasks lifecycle, event wake and duplicate delivery. Run `node --test polyfills/events/muse/test/recurring.test.ts` for recurring delivery and watch confirmation. With Muse installed, `node tools/muse-grok/marketplace.mjs` regenerates the catalog after a package change. Add `--check` to verify all six hashes and names in a disposable profile. Run `node tools/muse-grok/codex-ignores-muse.mjs` with Codex installed to check the two shared plugin packages. Discovery has three additional package suites under `polyfills/server-cards/muse`, `polyfills/ard/muse` and `polyfills/server-cards/grok-bot`.


### Build an install kit

From the checkout, run `python3 tools/muse-grok/package.py --kit agentpolyfill-hosts.zip`. Extract the ZIP and open the `agentpolyfill-hosts` folder before following the install instructions. The archive includes the bundled launchers, the test job, the install script and the notices. The packaging command uses an explicit file list and fixed timestamps. Two builds from identical files produce the same bytes.

For a repeatable Tasks interoperability run, start `polyfills/tasks/codex/test/interop/fastmcp_server.py` in the locked environment documented in the Tasks checkout. Set `MUSE_GROK_FASTMCP_URL` to its loopback MCP URL before running the integration tests. The Muse and Grok workflow defines this check for pushes and pull requests. It also runs the shared card, configuration, discovery and formatting rules against both committed Muse discovery bundles.
