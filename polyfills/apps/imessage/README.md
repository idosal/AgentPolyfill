# MCP Apps in iMessage

The Messages extension opens the original MCP app inside an agent’s reply. Hermes and Claude Channels can deliver replies directly from hosted servers marked with `"direct": true`. The receiver fetches the app from its original server and displays the tool result already captured in the conversation. The sender needs no public address or listening HTTP port.

## Direct replies from Hermes and Claude Channels

Keep the channel’s existing one-to-one iMessage conversation, its native reply provider and the configured HTTP MCP server. Start the local adapter with its private Unix socket. Configure the provider as described under **Tappable agent replies**. Omit `nativeDelivery` or set it to `"direct"`. Direct delivery shows the full server URL, including its path, to the recipient. Set `"direct": true` only on servers whose URL grants no access by itself. Unmarked servers use the ordinary channel reply.

For example, this service uses the existing hosted Budget server and Sendblue reply transport. Replace the example server, socket, DM and extension identifiers with the ones already used by the agent. The local socket directory must be owned by the operator and have mode 0700.

```json
{
  "socket": "/absolute/path/to/imessage-mcp-state/agent.sock",
  "chatId": "iMessage;-;+12025550100",
  "serverName": "budget",
  "mcpServers": { "budget": { "url": "https://budget.example/mcp", "direct": true } },
  "sendblue": {
    "fromNumber": "+12025550101",
    "teamId": "YOURTEAMID",
    "bundleId": "your.signed.MessagesExtension"
  }
}
```

Run `node agent-service.mjs service.json` with the provider credentials in the environment. The ready message reads `Native Messages direct delivery ready.`. The agent adapters use the same socket shown above.

The first eligible reply for a conversation and source includes a device invitation. Open it, review the exact MCP endpoint, tap **Connect this device**, then send the prepared confirmation in that same conversation. The invitation expires after ten minutes. The channel checks its usual sender admission and returns the encrypted original result. The seal authenticates the saved invocation together with the card’s result ID and exact caption. Changing either prevents the app from opening. Subsequent eligible replies open with one tap. The sender must be running to process the first confirmation. Once the encrypted card has arrived, the sender can go offline. The recipient still needs the Messages extension and access to the original MCP server.

If a recipient loses or replaces their device, the operator can run `node agent-service.mjs service.json --reset-direct-receiver budget` while the broker is running. This clears the receiver and outstanding invitations for that server name across its configurations in this conversation. The next eligible reply requires a fresh confirmation. Previously delivered ciphertext can still be read by the device that held its key.

The direct host currently supports anonymous Streamable HTTP over HTTPS, default resource policy, and locally interactive views. It reads the original HTML by URI, verifies its SHA-256 digest, and delivers the saved input and full tool result inside the isolated view. It advertises no upstream tool or resource operations to the app. A changed resource, changed permissions or missing device key prevents opening. The 5,000-character carrier and 64 KiB expanded-result limits apply to the saved invocation. HTML is fetched separately and is limited to 2 MiB. The broker resolves each host before direct delivery. An empty lookup, a failed lookup or any non-public address sends the reply through the ordinary channel. The extension also rejects non-public IP literals.

Local commands, credentialed HTTP servers, MCP sessions bound to the sender, oversized captures and unsupported app policies take the ordinary channel reply path. So does a server that speaks only MCP 2026-07-28: the phone's own reader opens a server with `initialize`, which that revision doesn't have. Such a server works in gateway mode. Leave `direct` unset when the app needs further MCP calls, a private network or sender-session state. Sendblue uses inline message state and Apple's template layout for direct cards. The transcript shows the provider caption and optional static artwork before the tap. Replies longer than its 1,024-character caption limit use the ordinary text channel. Set the optional numeric `appStoreId` on the provider after App Store distribution to enable its install link. Direct delivery carries the provider caption and any configured static provider artwork. Gateway-backed snapshots and live preview updates require gateway mode.

For the gateway workflow below, explicitly set `"nativeDelivery": "gateway"` in the native service config. Portable connectors and manually shared views use their existing gateway workflow. Delivery receipts, reverse proxy configuration and preview behavior described for that workflow apply to the gateway.

Direct delivery is tested in the iOS 17.5 simulator with Budget Allocator 2.0.4, Hermes and Claude Channels, with the provider intercepted locally. Delivery through a real provider to a physical iPhone is untested.

To reproduce the direct check, create a private temporary directory and run `python3 test/direct-native-producer.py --work DIR --budget PATH_TO_BUDGET_CLI --channel PATH_TO_OFFICIAL_IMESSAGE_SERVER_TS --bun PATH_TO_BUN --hermes-python PATH_TO_HERMES_PYTHON`. Once `DIR/ui.json` exists, run `python3 test/direct-native-receiver.py DIR SIMULATOR_UDID` in a second terminal. The first process keeps the isolated MCP server available after stopping the sender. Create `DIR/stop` after verification to close the test services.

## Run on the simulator

Use Node.js 22.22.2 or later and Xcode with an installed iOS simulator. From this directory, run `npm ci` and `npm run build`. Open `ios/MCPApps.xcodeproj` in Xcode and build the **MCPApps** scheme for an iPhone simulator. To install from the command line, boot the desired simulator, then run:

```sh
xcodebuild -project ios/MCPApps.xcodeproj -scheme MCPApps -sdk iphonesimulator \
  -destination 'generic/platform=iOS Simulator' -derivedDataPath /tmp/imessage-apps-build build
xcrun simctl install booted /tmp/imessage-apps-build/Build/Products/Debug-iphonesimulator/MCPApps.app
xcrun simctl launch booted com.apple.MobileSMS
```

Use a trusted local config with an `mcpServers` object. Each entry can specify a stdio `command`, `args`, `env` and `cwd`, or a Streamable HTTP `url` and `headers`. Here is a complete example configuration for the unchanged Budget Allocator.

```json
{
  "mcpServers": {
    "budget": {
      "command": "npx",
      "args": ["--yes", "@modelcontextprotocol/server-budget-allocator@2.0.4", "--stdio"]
    }
  }
}
```

Save the configuration as `servers.json`. The first command discovers the server's app-bearing tools. The second runs the selected tool once and prints a private owner link. Keep that process running.

```sh
node gateway.mjs servers.json budget
node gateway.mjs servers.json budget get-budget-data '{}'
```

In a simulator conversation, tap **+ → MCP Apps → Open MCP Apps**, paste the owner link into **Session link from your Mac**, and tap **Open session** or the keyboard's **Go**. Approve the gateway origin. Review the server and external destinations, then tap **Open app**. The view receives direct touch and keyboard input. Follow-up calls use the same MCP connection as the opening tool.

## Share a view

Tap **Share view** to stage a preview and a session-scoped recipient link in the composer. The person chooses whether to send it. When a shared card points to a new gateway, Messages shows its origin and asks for approval before contacting it. Choosing **Allow gateway** remembers that origin for this conversation. After approval, the recipient can open the original tool input and result while the gateway session is active. Choosing **Decline** leaves the page unopened. Forwarding a recipient link grants the next holder the same access. The owner link stays on the sender's device.

The received bubble labels a mirrored thumbnail “Last viewed”. It shows the most recently published picture of the app. Static previews back off to one capture every 12 seconds while open, and touching the app resumes faster checks. Each newly opened WebView starts with the original input and result. Apps can implement shared state through their server. Arbitrary transient DOM state is local to each running WebView.

Guests need the gateway owner’s approval to list tools, resources or resource templates. Opening the shared app uses its saved HTML, input and result. The app's tool calls and resource reads on its own server run without a prompt in Messages. A recipient's call or read prompts the gateway owner in the Mac terminal. Without an interactive terminal, recipient operations that need owner approval are declined. The dedicated `debug` test exercises `ui/message` by showing the exact text and requesting a native send after confirmation. It requires Apple's acknowledgement before reporting success. The shipping extension omits this optional operation.

The default gateway binds three ephemeral ports on the Mac loopback interface. An iOS simulator on that Mac can reach them. A physical phone needs three distinct HTTPS origins routed to that gateway. Configure `IMESSAGE_HOST_PORT`, `IMESSAGE_PROXY_PORT`, `IMESSAGE_VIEW_PORT` and the corresponding `_ORIGIN` variables for the three reverse proxies. Forward the public HTTP Host header. A View requesting a particular domain requires a matching configured view origin. Use signing for a physical device. The session expires after one hour, when its original server disconnects, or when the gateway stops.

## Protocol and compatibility

The gateway speaks MCP 2026-07-28 and the 2025 revisions. It asks a server for the newer one first (`server/discover`) and falls back to the `initialize` handshake. A local command is started one extra time for that question. The gateway negotiates the MCP Apps extension, discovers the tool's UI metadata and reads the linked resource. The WebKit host uses the SDK AppBridge. The proxy and the original app document occupy separate origins from the host and from each other. The proxy checks the HTML digest. The app response applies the resource's declared CSP and device-permission restrictions before WebKit parses the document. Credentials for the upstream server remain on the gateway. [Stable MCP Apps specification](https://github.com/modelcontextprotocol/ext-apps/blob/main/specification/2026-01-26/apps.mdx)

The host delivers the opening input and result after initialization, reports mobile dimensions and theme, and bridges tools and resources according to the original server's capabilities. Tool visibility is checked when a call arrives and rechecked before dispatch. The shipping host omits app-initiated chat messages. A dedicated MCP Debug test build exercises the native confirmed-send path. The originating agent session can receive the latest approved text or structured context on its next turn. Shared recipient grants and the standalone CLI omit agent context updates. The host currently offers inline display and fixed viewport dimensions. Follow-up reads and calls on the original server run without a prompt, and sharing app data with the agent asks first. Device permissions, model sampling, file downloads and host-to-view tool invocation are outside the advertised feature set. HTML resources have a 48 MiB limit. The CLI creates its own originating MCP session.

[HOST-CONFORMANCE.md](HOST-CONFORMANCE.md) maps each requirement of the stable specification to the code and tests. With an agent session on iOS 17.5, the host passes all 22 automatic and both host-assisted checks of the conformance app. Without one it passes 23 of 24, because the suite expects at least one chat or model-context modality and both are optional in the stable spec. The shipping build omits app-initiated chat messages, because the iOS simulator rejects Apple’s send for a confirmed message with `ChatKit.CommitPayloadError` code 1. Signed devices and live provider delivery are untested.

### Apps in Messages

| Unchanged app | In Messages (iOS 18.6 simulator) |
| --- | --- |
| Alpic conformance 0.1.2 | All 22 automatic in-view checks pass, including tool round trip, visibility, lifecycle, host context, origin separation and CSP. |
| Budget Allocator 2.0.4 | Works. A native drag changes the form value, **Share view** stages the changed chart with its recipient link, and the expanded view keeps the edited value when it resumes. |
| ShaderToy 2.0.4 | Works. The original WebGL canvas renders a shader passed in the tool arguments and responds to drags. |
| MCP Debug 2.0.4 | Opens. Its app-initiated chat message isn’t offered, because the simulator rejects the confirmed send. |
| OpenStreetMap interoperability fixture | Works. The raster tile draws and zooms with a tap. |
| Cesium map 2.0.4 | Doesn’t render. Its bindings need dynamic JavaScript evaluation, which the host’s CSP blocks. |

On iOS 18.6 simulators, Messages refuses to deliver app cards to the built-in test recipients and reports a satellite-delivery error, although ordinary text arrives, so received replies are tested on iOS 17.5. A recipient link opens the original app. A follow-up tool request made with it needs approval at the Mac, while the owner link’s request doesn’t. Delivery to physical devices is untested.

### Repeat the native checks

Boot an iPhone simulator with Apple's prepopulated test conversations. Set up the published server in a trusted local config. For the independent conformance app use the `mcp-apps-conformance@0.1.2` npm executable with `--stdio`. The verifier builds the extension, installs it, launches the actual Messages UI, and enters the private owner link in the extension. For the conformance case it drives the published suite in that extension's debug WebKit context. The runner stops its own gateway at the end and prints the directory where Xcode wrote its results.

```sh
python3 test/simulator.py SIMULATOR-UDID servers.json conformance run_conformance --case conformance --agent-session
python3 test/simulator.py SIMULATOR-UDID servers.json budget get-budget-data --case budget
```

The `debug`, `shader`, `map` and `raster` cases exercise other existing fixtures. Pass a shader's actual input with `--args`. The `map` assertion reports a failure if the published Cesium renderer shows its error state. Run the ordinary `smoke` case to open another app without fixture-specific assertions.

### Security limits

The gateway enrolls the device key that requested the code the recipient sends in the paired conversation. Someone who persuades the recipient to send a code from another device can enroll that device. Direct delivery requires a confirmation authenticated with a key derived from the device’s private key and the sender’s public key.

## Agent tool calls in Messages

Pair the **MCP Apps** extension once with a dedicated agent conversation. Each captured app tool invocation adds a row to that conversation's inbox. Hermes and Claude Channels have native adapters. Codex, T3 Code with Codex, Pi, OpenCode, Copilot CLI, Cursor, Antigravity and Grok Bot have their own routes. [Agent setup and compatibility](AGENT-HOSTS.md) Tap the row to open the original app. Reopening an older row starts a fresh WebView with that invocation's original arguments and result. Follow-up operations use its original MCP connection.

**Add inbox to chat** puts a live inbox card in the Messages composer. A tap on a row can render the original app directly inside the card. The expanded extension provides more space for controls. The default agent transport delivers a text notice. The optional native reply transport below uses the agent's final text as the caption of an app bubble. Apple requires a visible Messages extension and a recent user interaction to send an app message. Sending the reusable native card is a user action. Apple also offers custom interactive messages on the separately provisioned Messages for Business transport. [Apple Messages sending API](https://developer.apple.com/documentation/messages/msconversation/send%28_%3Acompletionhandler%3A%29-9krz) · [Messages for Business interactive messages](https://register.apple.com/resources/messages/msp-api-tutorial/imessage-apps)

### Pair a gateway conversation

1. Install the extension as above. Create a private directory for the Unix socket and invocation receipts with `mkdir -m 700 imessage-mcp-state`. Upstream credentials belong in trusted local configuration.
2. Create a service configuration like the following. Use the actual absolute path on your Mac and the exact chat GUID from the configured channel. Run one service for the selected conversation and upstream server.

```json
{
  "nativeDelivery": "gateway",
  "socket": "/absolute/path/to/imessage-mcp-state/agent.sock",
  "chatId": "iMessage;-;person@example.com",
  "serverName": "budget",
  "mcpServers": {
    "budget": {
      "command": "npx",
      "args": ["--yes", "@modelcontextprotocol/server-budget-allocator@2.0.4", "--stdio"]
    }
  },
  "approvedDomains": []
}
```

3. Start `node agent-service.mjs service.json`. For a new native reply from Hermes or Claude Channels, tap the received bubble, review the gateway and external destinations, choose **Connect this conversation**, and send the prepared confirmation in the same DM. Open the reply again after sending. Each device does this once per conversation. The existing channel checks the sender before the confirmation reaches the agent. The extension keeps its signing key in the device Keychain. A copy received in another conversation does not authorize its recipient. If Messages changes its local participant identifiers, confirming again moves this gateway’s local connection to the newly confirmed chat.

   For portable agents, older cards, or a manually added inbox, run `node agent-service.mjs service.json --print-pairing-link` in a private terminal while the service is running. Enter the URL in **Messages → + → MCP Apps → Open MCP Apps**. Check the chat GUID, origin and destinations, then choose **Pair**. The command reads the link through the owner’s Unix socket. Normal startup logs omit it. Keep the link out of chat. **Unpair** removes the local connection. Restarting the gateway rotates its identity unless retention is configured.
4. Configure the desired agent below. Expose the upstream through this adapter for the agent session. A tool that the agent already ran through an independent MCP client cannot be recovered with its live connection through an after-tool hook.

For a physical device using gateway mode, set service `endpoints.host`, `endpoints.proxy`, and `endpoints.view` to three distinct HTTPS origins, each with an `origin` and a numeric loopback `port` for its reverse proxy. For example, a host endpoint might be `{"origin":"https://host.example.com","port":4101}`. The original server may use stdio or stateful Streamable HTTP. The service keeps active results for one hour. It records a hash of each adapter invocation ID in private SQLite storage before dispatch, so an ambiguous or retried request with that ID cannot repeat an upstream write. The default configuration keeps the original result in memory.

### Multiple servers and saved replies

To expose several existing entries from `mcpServers` in the same conversation, set `"serverNames": ["planning", "forecast"]` in the service configuration. The receiver pairs once. The model sees names such as `planning__get-budget-data` and `forecast__get-budget-data`. Long or unusual names get stable hashed aliases. The original app receives its server’s tool name, input and result. Single-server configurations keep their existing tool names. Each app uses its own original MCP connection for follow-up requests. Each app's tool calls and resource reads go to its own server without a prompt.

To reopen the same received reply after a Mac service restart, add this optional setting to the service configuration.

```json
{ "resultRetention": { "hours": 24, "keyEnv": "IMESSAGE_RESULT_KEY" } }
```

Enable retention before the call you want to save. Supply a persistent, randomly generated 32-byte key as 64 hexadecimal characters in the named environment variable. Keep it in your service’s secret store. Use the same private socket directory, conversation and endpoints after a restart. Retention uses AES-256-GCM for the pairing identity, original HTML, input, tool result, preview and caption. Configure 1–168 hours, measured from the call. Set `"retainResults": false` on a server entry to keep its results in memory only. The archive holds up to 128 records and 96 MiB of encrypted payloads. The oldest records are evicted first. An individual encrypted app payload over 64 MiB stays in memory only.

After a restart or the end of the live session, a paired tap opens the original input and result with fresh view credentials. Local app interactions still work. Follow-up MCP operations and agent-context writes require the original live session. Game progress is local to the opened WebView. Lost connectivity retries the read-only status check for up to a minute. Reopening never repeats the opening tool call.

With retention enabled, a broker restart can also happen **between the tool result and the agent’s final reply**. A running Hermes or Claude Channels adapter can still submit that reply for the original inbound message. The broker keeps an encrypted list of its ordered app references and submission states for one hour from the first call. The adapter’s own admission deadline still applies. A portable agent such as Codex must pair again after a broker restart.

Recovery waits for the adapter to submit the final reply. If delivery was already acknowledged, submitting the same answer returns the saved status. If the provider may have received a card, the adapter reports `unconfirmed` and suppresses both a second submission and a plain-text duplicate. It also reports `unconfirmed` if a tool was interrupted or an unsent app in the group is unavailable. A memory-only app in a mixed turn contributes an opaque reference to this check.

To revoke saved replies for everyone, signal the running retention-enabled broker with `SIGUSR2`. It deletes the saved results and pairing identity, preserves invocation receipts, and shuts down. Restart it to create a fresh pairing. Do this before turning retention off if you want previously saved data erased. **Unpair** removes just that device’s pairing. Changing the selected server definitions or approved destinations also invalidates the saved pairing. A wrong encryption key or conversation cannot open the archive.

A saved reply survives a broker restart between its arrival and the tap, and the bubble opens the original app. With two servers that share tool names, a reply whose preview isn’t ready yet arrives as text and gains its tappable chart when the renderer finishes, and each server sees one tool call.

Repeat the restart case with `--restart-service --probe-doom-renderer` on the saved DOOM receiver command below. For the two-server case, use `python3 test/multi-budget-receiver.py --udid SIMULATOR-UDID --budget /path/to/server-budget-allocator/dist/index.js`. Both drivers intercept the commercial provider locally.

`--crash-before-reply --probe-doom-renderer` kills the broker before the final answer. The test expects the Claude Channels adapter to submit its answer twice and the receiver to get exactly one card that opens the original app.

Add `--queued-preview` to the Budget receiver test to hold both snapshot workers while a third result arrives. The test expects the reply to gain its chart in place, open on tap and update after a slider change, with one opening call per server.

A View that declares `blob:` frames can embed its own generated document on WebKit. On loopback the agent service allocates an exclusive port for that invocation. To enable this for a public HTTPS deployment, set `endpoints.view.invocationSubdomains` to `true`, route wildcard DNS and TLS for `*.<view hostname>` to the existing view listener, and preserve the original Host header. Keep the host and proxy outside that wildcard. The gateway binds the exact hostname and path to one invocation. The ordinary shared origin and apps requesting a fixed `ui.domain` keep the existing ancestor restriction.

Pairing consents to the selected source and the listed CSP destinations. An app that requests other destinations or triggers an HTML review warning shows an additional review before rendering. The host checks resource HTML, hashes it before the initial tool call, and supports `allowedHashes` and `blockedHashes` on the server entry. The expected hashes are lowercase SHA-256 hex. RPC audits record method, role and logging severity. Arguments, credentials, app log bodies and result metadata stay out of those audit events.

### Tappable agent replies

For a phone-number iMessage DM, a Blooio peer-to-peer channel can send the agent's final text as a native app bubble. The channel must send from the same iMessage identity already used by the agent. The recipient needs the signed MCP Apps extension installed. For servers marked with `"direct": true`, recipients can connect from their first eligible Hermes or Claude Channels reply. The MCP app and upstream server need no changes. [Blooio custom bubbles](https://docs.blooio.com/guides/custom-bubbles)

Messages can show a preview before the recipient opens the app. By default the static Blooio bubble displays the agent's reply and the tool title. To include a short excerpt from an original result, list its tool in `preview.textTools`. That excerpt becomes visible to the provider and the conversation. Only user-visible text is eligible. Errors, structured fields and private metadata are excluded. An optional `preview.imageUrl` supplies fixed public HTTPS artwork for this service. Messages decides how much text fits.

Set `chatId` to the exact `iMessage;-;+…` DM GUID. Add the following object to the service configuration and supply `BLOOIO_API_KEY` to the daemon's environment. Use the identifiers of the signed Messages extension and the provisioned sending channel.

```json
{
  "blooio": {
    "channelId": "YOUR_CHANNEL_ID",
    "teamId": "YOURTEAMID",
    "bundleId": "org.agentpolyfill.MCPApps.MessagesExtension",
    "preview": {
      "textTools": ["get-budget-data"],
      "imageUrl": "https://example.org/budget-allocator.png"
    }
  }
}
```

For a live image preview in the transcript, configure a Sendblue App Card on the same phone-number DM. Choose one provider per service. Set `SENDBLUE_API_KEY_ID` and `SENDBLUE_API_SECRET_KEY` on the daemon and use the agent’s existing sending number for `fromNumber`. Sendblue requires a paid, compatible V2 iMessage line. If you supply publisher artwork, its URL must directly serve a public image of up to 10 MiB over HTTPS. [Sendblue App Cards](https://docs.sendblue.com/api-v2/app-cards/)

```json
{
  "sendblue": {
    "fromNumber": "+12025550104",
    "teamId": "YOURTEAMID",
    "bundleId": "org.agentpolyfill.MCPApps.MessagesExtension"
  }
}
```

**Live replies show previews automatically.** A paired receiver shows the first eligible image returned by the tool. If there is none, the Mac captures a snapshot of the original app when it can render offline. The configuration above enables both paths. The receiver needs its conversation pairing and a reachable Mac while the result is available.

When the paired recipient taps **Open & update preview**, the expanded Messages extension captures the app viewport about every two seconds. A changed frame replaces the previous picture in the same invocation on the gateway. A visible live bubble checks about every three seconds and downloads pixels only when its revision changes. Returning to the conversation shows the last captured frame. iOS controls when a transcript view is active. Apple’s alternate layout, unpaired devices and static provider cards keep their delivery-time appearance. Gateway frames expire with the invocation. The provider receives no frame uploads. Host approval dialogs are excluded, and capture ends when the WebView closes. `preview.appSnapshots` also controls eligibility for these updates. [Apple live layouts](https://developer.apple.com/documentation/messages/msmessagelivelayout)

A view that needs a network request to draw its first frame keeps the text preview until someone opens it. A declared domain that the view never uses allows an offline snapshot. An eligible image in the original tool result or configured publisher artwork can appear immediately. Opening the app allows its declared destinations under the normal sandbox. The receiver then captures that actual session without repeating the tool call.

The receiver reads an eligible standard MCP image block from the saved result. PNG and JPEG images up to 1 MiB are eligible when the result succeeded and the image audience includes the user or is unspecified. The receiver verifies the file type and limits source images to 32 megapixels before decoding a thumbnail up to 512 pixels on its longest side. The tool-result image stays out of the provider request. Configured publisher artwork remains visible if the saved thumbnail is unavailable. [MCP tool result content](https://modelcontextprotocol.io/specification/2025-11-25/server/tools#image-content)

For a snapshot, the Mac runs the original HTML with the saved input and result in an offline, sandboxed Chrome context. The reply is submitted as soon as its tools finish. A visible paired live bubble receives the thumbnail when it is ready. Views with loading warnings, errors or assistant-only result blocks skip capture. An attempted external request, an uncaught renderer error or a blank frame suppresses the offline thumbnail. Eligible network apps can show their first private app frame after opening. Snapshotting requires Google Chrome installed on the gateway Mac. The gateway runs two snapshot captures at a time and queues up to eight more in arrival order. If the queue is full, the paired bubble retries on its next visible preview check. Receiving a live frame or expiring the result cancels its pending capture. After a browser failure, the next authenticated preview reads can trigger one capture retry using the saved result. A reply still opens when the renderer is unavailable.

The receiving conversation downloads the thumbnail privately from the paired Mac. To restrict either source, set `sendblue.preview.resultImages` or `sendblue.preview.appSnapshots` to a list of tool names or `false` in the gateway configuration. Explicit restrictions continue to apply after upgrading. Result text excerpts still require `preview.textTools` because they enter the provider caption.

The extension displays any attached artwork immediately. A paired receiver then reads the saved caption and thumbnail from the Mac. Tapping the bubble opens the original invocation. Displaying a preview makes no MCP request. [Apple live message layouts](https://developer.apple.com/documentation/messages/msmessagelivelayout)

Hermes and Claude Channels use direct delivery only for eligible servers marked with `"direct": true`. The receiver fetches the original HTML from the MCP server and opens it with the encrypted input and result from the bubble. The sender can already be offline. In gateway mode the receiver retrieves the saved HTML, input and result from the paired gateway. Both modes preserve the original tool invocation. [Direct delivery and requirements](#readme) · [Apple’s message URL](https://developer.apple.com/documentation/messages/msmessage/url)

The agent's tool invocation saves the original resource, input and result. When the agent replies to that inbound event, the daemon submits the caption and an opaque reference to the saved result. The pairing credential stays in the recipient's Keychain. Messages passes the selected bubble to the extension, which resolves its reference against that conversation's paired service. Opening a result never calls the original tool. Each invocation in a multi-app turn gets its own bubble. The final caption accompanies the most recent result. A provider acknowledgment records submission. A failed or ambiguous submission leaves the result in the paired inbox. [Apple message selection](https://developer.apple.com/documentation/messages/msmessagesappviewcontroller/didselect%28_%3Aconversation%3A%29)

With Sendblue, the agent can check each card in order. Claude Channels and portable agents use `imessage_delivery`. Hermes uses `imessage_delivery_status` for the most recent app reply in the current session. A successful submission records `submitted`. A provider receipt can advance it to `sent`, `delivered`, `declined` or `failed`. A timeout with no provider evidence stays `unconfirmed`. Checking status uses the original message handle and sends no message. To receive callbacks, configure an HTTPS `endpoints.host.origin`, set `sendblue.statusCallbackSecretEnv` to the name of an environment variable, and configure its value as the global webhook secret in Sendblue. Encrypted result retention preserves received status across a broker restart. [Sendblue webhook authentication](https://docs.sendblue.com/security) · [Sendblue status lookup](https://docs.sendblue.com/api/resources/messages/methods/get_status)

### Hermes with BlueBubbles

Configure the Hermes BlueBubbles platform and its sender admission settings. Install this directory's `hermes/` plugin under the Hermes home used by the gateway. The plugin registers model-visible upstream tools in the `imessage-mcp-apps` toolset. Enable that toolset if the profile restricts its available tools. Use the same socket as the service and restart the Hermes gateway after changing its tool configuration. [Hermes BlueBubbles setup](https://hermes-agent.nousresearch.com/docs/user-guide/messaging/bluebubbles)

```sh
mkdir -p ~/.hermes/plugins
ln -s "$PWD/hermes" ~/.hermes/plugins/imessage-mcp-apps
```

Merge the following into the gateway's Hermes config.

```yaml
plugins:
  enabled: [imessage-mcp-apps]
  entries:
    imessage-mcp-apps:
      settings:
        socket: /absolute/path/to/imessage-mcp-state/agent.sock
```

A user message such as “Show my budget” can select `imessage_get-budget-data`. The plugin checks the bound BlueBubbles conversation, actor and tool-call ID. The model gets the public textual result and a notice identifying the app result. In native mode the plugin reuses the BlueBubbles adapter's normal sender admission and routes the final text for that event through the configured native channel. A tool without an app continues to return its ordinary public result.

### Claude Code Channels

Set up Anthropic's official iMessage channel, including Bun and sender admission, on the Mac. This wrapper owns the official channel child for a dedicated Claude session. Configure the child in `channel.json`. Use the installed channel's actual command and absolute paths. [Official iMessage channel](https://github.com/anthropics/claude-plugins-official/tree/main/external_plugins/imessage) · [Claude Code Channels](https://code.claude.com/docs/en/channels-reference)

```json
{
  "socket": "/absolute/path/to/imessage-mcp-state/agent.sock",
  "channel": {
    "command": "/absolute/path/to/bun",
    "args": ["/absolute/path/to/imessage/server.ts"]
  }
}
```

Register the wrapper in the dedicated session's MCP config, for example `claude-mcp.json`. Launch from a trusted working directory using the installed Claude Code version's development-channel option.

```json
{
  "mcpServers": {
    "imessage-apps": {
      "command": "node",
      "args": ["/absolute/path/to/imessage/claude-channel.mjs", "/absolute/path/to/channel.json"]
    }
  }
}
```

```sh
claude --strict-mcp-config --mcp-config claude-mcp.json \
  --dangerously-load-development-channels server:imessage-apps
```

The wrapper forwards admitted events from the configured chat. Claude passes the originating event's message ID and the original tool arguments to an `app_…` tool. It can finish an earlier request after another message arrives. It tracks up to 64 message IDs for 15 minutes and rechecks channel access before dispatching the tool and before returning its result. In native mode, repeating the same tool and arguments for that message reuses the original invocation. A new message can request the same action again.

In default mode the wrapper posts a text notice with the result label. In native mode Claude calls `reply` with its final text and the same `channel_message_id`. The wrapper rechecks channel admission before submitting the bubble. The gateway waits for tool calls already in progress for that message. Replies with separate file attachments use the official channel's ordinary multipart delivery. A failed notice leaves the existing result accessible in the paired inbox. Follow the official channel's instructions for access control and run a single reader for the channel.

### Reproduce the agent and compliance tests

```sh
npm run build
node --test test/*.test.mjs
python3 test/simulator.py SIMULATOR-UDID servers.json conformance run_conformance --case conformance --agent-session
python3 test/simulator.py SIMULATOR-UDID unused.json lifecycle audit --case lifecycle
python3 test/agent-simulator.py SIMULATOR-UDID \
  --budget /absolute/path/to/mcp-budget-allocator-server \
  --hermes-python /absolute/path/to/hermes/venv/bin/python \
  --bun /absolute/path/to/bun --channel /absolute/path/to/imessage/server.ts
```

The lifecycle case creates its own fixture configuration. The agent test uses the published Budget Allocator 2.0.4, Hermes v0.23.4 with its BlueBubbles HTTP dependencies, an installed copy of Anthropic's channel, and Apple's prepopulated simulator conversation. It creates an isolated Hermes home, a synthetic Messages database, a local BlueBubbles API peer and a deterministic model. The official channel's outgoing AppleScript is captured locally. Test artifacts are written to a private temporary directory. The two agents run after the empty card appears in the composer. The test expects both results to arrive there, opens each in the card and the panel, and revisits the first. It counts upstream calls and checks the connection identity.

Add `--native-replies` to capture Hermes and Claude’s final outbound requests with a local provider double. Add `--receiver` to have a temporary simulator sender send those exact captions and app-state URLs through Apple’s fictional two-participant Messages conversation. The receiver pairs once and starts the conversation. The test locates each new incoming reply after a unique text control, taps its caption in the transcript, and drags a slider in the original app.

For live artwork, add `--provider sendblue --receiver --release --record --preview-artwork /path/to/screenshot.png` to the Budget Allocator run. Use the [pinned upstream PNG](https://raw.githubusercontent.com/modelcontextprotocol/ext-apps/87bcdc8cb626d214917f7485595169d1540db61d/examples/budget-allocator-server/screenshot.png). The test finds the chart in each new incoming reply, taps its center and drags the Marketing slider, and expects one opening tool call per agent. The provider request is intercepted locally.

For a snapshot of the actual Budget Allocator, use the Budget command above with `--agent pi --host-bin /path/to/pi --provider sendblue --app-snapshot --receiver --release --record`. The sender supplies no artwork. The test checks that the tool returned no image, the paired preview is private, the received bubble contains the five chart segments, a tap on those pixels opens the interactive slider, and the upstream trace contains one call.

A received reply survives the receiver extension being terminated. Leaving and re-entering the conversation restores the same tappable reply, and every reopen shares the one original tool call.

Open the received Arcade reply, tap the DOOM cover, then tap the running canvas. A hardware keyboard can select sound, start a game and move in Hangar. The expanded extension routes physical key presses to the selected canvas in its own frame, and no on-screen keyboard is shown for a canvas, so canvas games need a hardware keyboard. The keyboard receiver stays in an isolated WebKit content world and exposes no native handler to app scripts. The host adds no game controls, and the published viewer bytes, declared CSP and sandbox flags are preserved.

To repeat the keyboard check against an existing result, use `test/replay-doom.py --hardware-keyboard` with the archive, original view and receiver simulator. The test verifies the keyboard in a native field, opens the received reply, recognizes the E1M1 Hangar automap and compares wall positions after movement. Add `--verify-keyboard-focus` for a canvas and a text editor in separate sandbox frames. Use `--simulator-hid /absolute/path/to/axe` for receiver-addressed keyboard events, or `--standalone-keyboard` for the plain WKWebView comparison.

For a new Arcade invocation, use `--doom --agent codex --codex-signed-in --provider sendblue --receiver --release --record` with the simulator UDID and installed channel. To verify an **existing** invocation after that test service has closed, run the following against its private archive and pinned game-viewer HTML. This test-only path reuses the completed result and original agent caption with a fresh receiver pairing. The provider is intercepted locally.

```sh
python3 test/replay-doom.py --archive /path/to/completed-run --view /path/to/game-viewer.html --udid "$SIMULATOR_UDID" --probe-doom-renderer
```

To test an image generated for the incoming request, use the unmodified upstream QR server. Install its declared Python dependencies and `zxing-cpp` in the interpreter passed to `--qr-python`. The test uses the upstream revision below with Python MCP SDK 1.26.0. Supply your installed channel and Pi CLI paths. The test generates a fresh value, confirms the Mac saved the original PNG byte-for-byte, and decodes the visible QR in both the received bubble and the opened app. The simulator sender receives only the captured card. [Upstream QR app](https://github.com/modelcontextprotocol/ext-apps/blob/f9abb74fc0a84e4a91f8c4db63a0d9b1328273de/examples/qr-server/server.py)

```sh
python3 test/agent-simulator.py SIMULATOR-UDID \
  --qr /path/to/ext-apps/examples/qr-server/server.py --qr-python /path/to/qr-venv/bin/python \
  --channel /path/to/external_plugins/imessage/server.ts --bun /path/to/bun \
  --agent pi --host-bin /path/to/pi --provider sendblue --receiver --release --record
```

With Blooio’s static template, the receiver’s transcript shows the result text and the app icon, and configured publisher artwork appears only on the sender’s side. Tapping the bubble opens the unchanged app.

To exercise the static transport, use the same artwork command with `--provider blooio`. Both tests verify the image digest and use those same bytes on the simulator sender. Recording requires FFmpeg, and raw recordings can contain pairing credentials, so keep them private.

A Map 2.0.4 reply shows its saved bounds in the bubble, but its Cesium viewer hits the CSP error described above. The gateway serves the published HTML unchanged, with the declared domains and original sandbox. `--map PATH --receiver --release --expect-cesium-csp-error` checks for that error, and without the flag the test requires a working globe and camera movement.

For a hands-on demo, add `--receiver --demo-minutes 45` and keep Simulator’s Messages process open. Tap either received caption while the gateway is running. Restarting Messages clears Apple’s simulated conversation. The test restores the normal extension when the demo ends.
