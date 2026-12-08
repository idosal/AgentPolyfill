# Receiving an agent’s app reply in Messages

Hermes and Claude Channels can send direct replies from eligible servers marked with `"direct": true`. Direct delivery shows the full server URL, including its path, to the recipient. Mark only servers whose URL grants no access by itself. Direct delivery requires every resolved address to be public. An unmarked server or an ineligible address uses the ordinary channel reply. The other agents use the gateway described below. [Direct reply setup](README.md#direct-replies-from-hermes-and-claude-channels)

Use one Mac gateway for a dedicated one-to-one iMessage conversation. When its agent calls an app tool, the gateway keeps the original input, result and MCP connection. The agent sends its final answer with the resulting app card. Tapping the received artwork opens that invocation directly in Messages. A paired live card can display the image an app tool returned. A configured public image can supply publisher artwork. An allowed excerpt can show text from the individual result.

## Choose an agent

With Codex and the hosted Arcade server, a received DOOM reply opens the original viewer and cover in Messages, and once it has been opened the cover can also appear in the transcript. The first bubble shows its text fallback, because the cover needs network access to render.

| Agent | Connection and activation | Status |
| --- | --- | --- |
| Claude Channels | The native wrapper receives the official iMessage channel notification and intercepts its reply tool. | Works with signed-in Claude Code through the official channel. The reply shows the chart and opens the original app. |
| Hermes | The native plugin receives an admitted BlueBubbles event and intercepts the final gateway reply. | Works with the Hermes gateway and a local Ollama model, and the final reply goes out as a native card. |
| Codex | Add the connector to the active Codex profile. The [Codex Events plugin](../../events/codex) can wake supported interactive sessions. | Works with signed-in Codex. Through Events, the paired idle terminal thread wakes for the message while other open threads stay idle. |
| T3 Code with Codex | Use the T3 provider’s Codex profile. Use the [T3 Events adapter](../../events/t3) for a T3-thread wake. | Works. The T3 Events watcher wakes an existing T3 0.1.13 thread with a signed-in Codex provider, and the reply appears in that thread. |
| Pi | Load the connector as a direct tool in the agent’s MCP configuration. Use [Pi Events](../../events/pi) for watches. | Works with Pi’s RPC client and a local Ollama model, which pairs, registers a watch and answers the event with one original call. Some local models fail to complete the turn. |
| OpenCode | Add a local MCP server to the workspace or user configuration. Use [OpenCode Events](../../events/opencode) for watches. | Works with a local Ollama model. |
| GitHub Copilot CLI | Add a local MCP server to the private CLI profile. Use [Copilot Events](../../events/copilot) for supported interactive sessions. | Works with the signed-in CLI. The reply shows the chart, opens the saved result and updates after a slider change. |
| Cursor | Add the connector to the private workspace or user MCP configuration and approve it. Read on an active turn. | Works in the classic editor once the project server is enabled in Customize → MCPs. The standalone CLI is untested. |
| Antigravity | Add the connector to the selected MCP profile. [Antigravity Events](../../events/antigravity) provides next-turn delivery in the CLI and an optional idle-wake sidecar in the App. | Works with the signed-in CLI. The bubble shows the chart before the tap, opens the original app and updates after a slider change. |
| Grok Bot | Use the shell bridge with the Bot’s approved local Mac command route. A cloud routine needs a separate route to the gateway. | Works through the Bot’s local Mac command route, and a malformed request stops before dispatch. Opening its reply on a paired receiver and an unattended hosted routine are untested. |

All ten agents are tested in the iOS 17.5 simulator with Budget Allocator 2.0.4 and the Sendblue provider intercepted locally. Delivery through a real provider is untested.

An image returned by a tool reaches the received reply. With the unchanged upstream QR server, Pi, the Claude channel and Hermes each deliver a scannable code that opens its matching original in Messages. For the other agents only the Mac side of this route is tested.

For new Hermes and Claude Channels native replies, tap the first received bubble, choose **Connect this conversation**, then send the prepared message in that DM. Open the bubble again to use the original result. The channel consumes the confirmation before model delivery. Future replies use the device key saved for that conversation. The portable connectors below use their own setup.

## Connect a local agent

1. Follow [pairing and native sender setup](README.md#pair-a-gateway-conversation) to configure the Mac service, the upstream MCP server, the native delivery provider, and the receiver extension. Use the agent’s existing sending line. Live Sendblue replies automatically show a returned image or a snapshot of the app for eligible tools. All agents use the same gateway defaults. Use `preview.imageUrl` for optional fixed publisher artwork.
2. For the eight additional profiles, add the following property to the service configuration, replacing the executable paths and the host name. The Mac reader uses the official iMessage channel’s access configuration. Allow the selected DM in that channel before starting the service. Assign one reader and agent to the DM. The Hermes and Claude native adapters use their existing [setup](README.md#agent-tool-calls-in-messages).

   ```json
   {
     "portableChannel": {
       "host": "codex",
       "channel": {
         "command": "/absolute/path/to/bun",
         "args": ["/absolute/path/to/external_plugins/imessage/server.ts"],
         "env": {"IMESSAGE_ACCESS_MODE": "static"}
       }
     }
   }
   ```

3. Run `node agent-service.mjs service.json`. To pair the receiver extension, run `node agent-service.mjs service.json --print-pairing-link` in a private terminal. The running service prints a separate one-use code to enroll the agent. Enter the code in the dedicated private agent session. Both values are sensitive.
4. Run the following in this directory on the gateway Mac to print the connector entry. Merge it into the chosen agent configuration and reload the MCP connection. The command writes to stdout.

   ```sh
   node host-config.mjs codex /absolute/private/agent.sock
   ```

   Use `codex` or `t3-codex` for the active Codex `config.toml`, `pi` for the agent’s `mcp.json`, `opencode` for `opencode.json`, `copilot` for `mcp-config.json`, `cursor` for `.cursor/mcp.json`, or `antigravity` for `~/.gemini/config/mcp_config.json`. Cursor CLI can approve this entry with `agent mcp enable messages`. Antigravity CLI also supports `agy mcp add messages -- COMMAND ARGS…`. Grok uses the shell instructions below.
5. Ask the private agent session to pair and handle replies. For example:

   > Pair Messages with the code I supplied. Check for any waiting message. For each incoming message, read it, use the relevant app tool, and send your final answer through imessage_reply. Keep the grant private. If the Events plugin is available, watch imessage.received on messages with the separate watch key and check again when it fires.

A watch starts at the current event position. Checking the inbox also finds unanswered messages that arrived after enrollment and before the watch started. A watch payload carries an opaque reference. The session calls `imessage_receive` to read the message and `app_<tool>` with its original tool arguments. Tool names that require normalization use a stable hash and appear in discovery. A text-only answer uses the same reply command. The assistant must submit its answer through that command. Text printed solely in its terminal stays in the terminal.

## Grok Bot shell

Grok Bot offers a terminal on its persistent cloud computer. Run one shell bridge for the dedicated conversation. It keeps the upstream MCP session alive between individual shell calls. On the Bot’s computer, install this directory’s dependencies with `npm ci` and create a mode-0700 directory for its socket. On the Mac, `node host-config.mjs grok-bot /absolute/private/agent.sock` prints the fixed command and arguments to be run there. [Grok Bot computer model](https://docs.x.ai/grok-bot/computer-and-apps)

For a remote Bot, provision a dedicated SSH alias with an enrolled host key and a credential restricted to the fixed Mac connector command. An OpenSSH authorized key can use `restrict,command="…"` so that credential only starts the connector. Start the following in a persistent process on the Bot’s computer, using the preconfigured alias. The service’s private Mac socket stays local.

```sh
node grok-session.mjs serve /absolute/private/bot.sock ssh -T -o BatchMode=yes -o StrictHostKeyChecking=yes imessage-mac
```

The Bot can run `node grok-session.mjs list /absolute/private/bot.sock` to discover tools. For each call, provide one JSON object containing `name` and `arguments` on standard input to `node grok-session.mjs call /absolute/private/bot.sock`. Its JSON output is the original MCP tool response. Pair, receive, invoke and reply in the same private conversation. Keep the grants out of command arguments, profiles and shared logs. The Bot account’s other Bots share its operating-system identity. Use this route only where that account is trusted for the DM. A local test can supply the Node command and arguments from the config generator directly in place of SSH.

## Session lifetime and retries

To retire the integration, unpair the conversation in the Messages extension. Disable the Messages MCP entry in the agent profile and remove its watch. For Claude, switch back to the official channel. For Hermes, disable the iMessage MCP Apps plugin and restart its gateway. Stop the Grok shell bridge if you use it, then stop the Mac service. Use the same procedure when switching to a host's native support so that only one reader answers the conversation.

Codex and its T3 backend supply the thread ID outside the tool arguments. Elsewhere, the service requires both the original MCP connection and the private session grant. Hosts that share one connection across chats depend on keeping the grant in the paired chat. Session and watch credentials are distinct. The agent can disconnect explicitly. The operator can signal the running service with `SIGHUP` to invalidate both keys and print a fresh one-use code. Re-enroll after a connector process restart when the host uses connection-scoped binding.

The queue retains up to 64 messages for 15 minutes and evicts the oldest on overflow. The channel rechecks admission before releasing content or acting. Identical calls to the same tool with the same arguments in one inbound message reuse the saved operation. A new message can intentionally request the same action again. The final reply waits for outstanding app calls. Duplicate submissions return the original status. An uncertain delivery stays unconfirmed. The Mac keeps hashed inbound and invocation receipts across service restarts. Restarting ends live MCP sessions. With optional encrypted result retention, the paired receiver can reopen the original result until expiry. The phone’s default pairing lasts for the current service process. The portable agent’s binding and pending work use a separate encrypted inbox in the owner-only broker directory. Restarting the broker preserves the original session grant and watcher cursor. A change to the broker configuration, a disconnect, or SIGHUP discards that binding and all pending messages. Connection-scoped hosts still need their original connector process. The broker removes pending work from disk before its first tool invocation or reply attempt, so recovery covers a crash before the agent acts. Keep portable-inbox.key private alongside the receipt database.

## Repeat the checks

For first-use confirmation with the existing Hermes or Claude DM, run the Budget simulator command with `--budget --native-replies` and one of `--only-channel hermes` or `--only-channel claude`, plus `--provider sendblue --app-snapshot --receiver --release --record --retain-test-result --connect-in-chat`. The test sends the same captured reply in two fictional conversations, sends the prepared text through Messages, checks the authorized tap and slider drag, and verifies the copy stays locked. A local relay presents the simulator-received text to the channel test database or BlueBubbles webhook. No real address is contacted.

For a receiver test that must survive a simulator interruption, add `--retain-test-result` to the Budget command. It generates a private, two-hour encrypted result store for that synthetic conversation. Grok’s private Bot receiver test and Cursor’s interactive editor receiver test enable this automatically. When the original test process exits, run `python3 test/resume-budget-receiver.py PRIVATE_RUN_DIR SIMULATOR_UDID --module-cache PRIVATE_CACHE`. It reopens the original pairing and captured provider reference, runs the receiver assertions, and checks that both the original MCP trace and provider submission count stayed fixed. To check an unpaired recipient, pass `--unpaired` with the captured Budget run. This exercises the same card with the broker offline and verifies that a tap asks for pairing and the private chart stays hidden. Keep the run directory private while the result is valid. For real deployments, configure encrypted result retention before sending replies that should survive a gateway restart.

For the automatic Budget snapshot, select a host and add `--provider sendblue --app-snapshot --receiver --release --record` to the Budget simulator command. Leave the preview configuration absent. Add `--codex-turn` for the Codex CLI or `--codex-turn --host-bin /absolute/path/to/t3` for a real T3 thread. These are isolated test profiles with a local Responses fixture. Use `--codex-turn --idle-codex` to open two real Codex terminals on a private app server. An incoming channel event wakes the paired idle terminal through the Events plugin. The test checks both thread histories and the upstream call count. The model runs on loopback. The Codex app-server isolation test remains available by omitting `--codex-turn`. Add `--preview-cadence` to the received Budget snapshot test to measure captures and reopen the original bubble before and after restarting the receiver extension.

For signed-in Claude Code, run the combined Budget command from a terminal with `--claude-code`. Confirm the newly created test folder and its local development channel. The signed-in Anthropic model receives a fictional budget request. The CLI has only the app and reply tools preapproved, and iMessage delivery stays local. Omit `--claude-code` for the separate channel protocol checks covering overlapping messages and retries.

For signed-in Codex, use `--agent codex --codex-signed-in` with the Budget receiver command. This uses the installed login, skips the user's MCP configuration and permits four connector tools in an ephemeral read-only session. The model receives the fictional request. The test checks the CLI's completed calls against the captured provider reply. Add `--idle-codex` to exercise a signed-in owner and spectator. For the equivalent T3 check, use `--agent t3-codex --codex-signed-in --idle-codex --host-bin /absolute/path/to/t3`. Use `--signed-channel-turn` for Copilot, Antigravity, OpenCode or Cursor. Use `--cursor-editor` with the classic editor launcher and enable the temporary workspace server in Customize → MCPs. Use `--ollama-model MODEL` with Pi RPC or the Hermes HTTP adapter. Use `--grok-native` with an authorized private QA Bot and local Mac command access. [Cursor MCP configuration](https://cursor.com/docs/mcp) · [Grok local computer](https://docs.x.ai/grok-bot/computer-and-apps)

To check DOOM, use the Codex receiver command with `--doom` in place of the Budget executable option, and omit `--app-snapshot`. The gameplay check requires the named Hangar automap and a change in wall positions after movement. Add `--probe-doom-renderer` to record the loading state and diagnose a failure. The test uses the public Arcade MCP endpoint and intercepts iMessage delivery locally.

After a successful run, use `python3 test/export-receiver-video.py PRIVATE_RUN OUTPUT.mp4`. For the combined Claude and Hermes run, use `--index 0` for Claude and `--index 1` for Hermes. Review the clip before sharing. The raw simulator footage includes the pairing screen.

Use the prerequisites and receiver command in [the simulator instructions](README.md#repeat-the-native-checks). Pass `--agent codex --receiver --release --provider sendblue --record --preview-artwork PINNED_PNG` to record the run. Use `--native-replies` in place of `--receiver` to check the captured card without starting Messages. Select a host using its profile name above. Pi, OpenCode and Copilot use their installed CLI, optionally selected with `--host-bin`. In Pi, the test enters RPC mode, approves the watch on the fictional DM and waits for the setup turn to settle before inserting the message. The Grok profile runs the shell bridge. Cursor and Antigravity default to SDK acceptance. Pass `--signed-channel-turn` to exercise their installed signed-in CLIs with the synthetic Budget conversation. The default `claude-hermes` run requires `--hermes-python`. Run `npm test` for the provider and session regression tests.
