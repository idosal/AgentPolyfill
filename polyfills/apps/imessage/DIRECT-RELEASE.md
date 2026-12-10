# MCP Apps for Messages • direct delivery

Direct delivery adds tappable app replies to existing one-to-one Hermes BlueBubbles and Claude Code iMessage Channels conversations. It requires the recipient's Messages extension, a channel provider that can send signed app cards from the agent's existing line, and a reachable MCP server marked with `"direct": true`. The first eligible reply asks the recipient to review the server and send a confirmation in the same conversation. Later replies take one tap. The sender may go offline once the encrypted reply arrives.

## Build

From `polyfills/apps/imessage`, run `npm ci`, `npm run build`, then `npm test`. Use Node 22.22.2 or later. Open `ios/MCPApps.xcodeproj`, select your Apple Developer team and matching bundle identifiers for both the containing app and its Messages extension, and build the **MCPApps** scheme. The build regenerates the renderer and its third-party notices. Set the provider's team and extension bundle identifiers to match the signed build.

## Try the included example

In a Messages conversation, open the app drawer, choose MCP Apps, then choose Try Budget Allocator. The extension loads a pinned copy of the original Budget Allocator 2.0.4 with synthetic data. The example runs in the same isolated direct viewer. The drawer also includes the privacy policy.

## Connect the existing channel

Create a private state directory with `mkdir -m 700 imessage-mcp-state`. Keep the configuration private. Replace the example identifiers, server and numbers with the configured values for the existing channel. Supply Sendblue's two secrets through `SENDBLUE_API_KEY_ID` and `SENDBLUE_API_SECRET_KEY` in the broker's environment. Sendblue requires a compatible paid V2 iMessage line. Alternatively, replace the `sendblue` block with `blooio` containing `channelId`, `teamId` and `bundleId`, and supply `BLOOIO_API_KEY`. A distributed app can also supply a numeric `appStoreId` on either provider. [Sendblue](https://docs.sendblue.com/api-v2/app-cards/) · [Blooio](https://docs.blooio.com/guides/custom-bubbles)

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

Run `node agent-service.mjs /absolute/path/to/service.json`. It should print `Native Messages direct delivery ready.` Keep the broker running while the agent receives requests and processes new device confirmations. [AGENT-HOSTS.md](AGENT-HOSTS.md) covers the setup for each agent. To replace a lost receiver, run `node agent-service.mjs /absolute/path/to/service.json --reset-direct-receiver budget` against the running broker. When the sender's key changes, the receiver displays the server address and asks before replacing the saved connection.

## Which apps open directly

Direct delivery shows the full server URL, including its path, to the recipient. Mark only servers whose URL grants no access by itself. The broker resolves the host before sending. Unmarked servers, failed lookups and hosts with any non-public address use the ordinary channel reply. The extension rejects non-public IP literals. The recipient reads the original UI resource from an anonymous HTTPS Streamable HTTP server. The extension verifies the resource's digest, enforces its isolated default policy and supplies the captured input and full result to the original app. Controls that run inside the view work locally. Direct mode advertises no upstream tool or resource operations to the view. Leave `direct` unset for apps that need these operations, a private network or sender-session state. Local command servers, protected endpoints, unsupported permissions and oversized captures use normal channel text. HTML is limited to 2 MiB, the expanded invocation to 64 KiB, and the entire message-state URL to 5,000 characters. The result seal binds the saved invocation to the card’s result ID and exact caption. The receiver refuses a mismatch. Direct template bubbles display the agent’s caption and optional provider artwork. The separate gateway mode supports richer app snapshots.

An uncertain provider response is recorded as unconfirmed. Repeated replies never replay an ambiguous provider submission. A long Sendblue answer uses the channel's text path. Treat the card as a captured interaction. Opening still requires the original server to return the same permitted resource.

## Simulator test

Install the Budget Allocator server, the official Claude iMessage channel and Bun, and Hermes with its BlueBubbles dependencies. Use the verifier with the installed paths and a private temporary directory. This test intercepts provider submissions and delivers them between the iOS 17.5 simulator's fictional participants. It drives the real adapters with deterministic agent turns.

```sh
python3 test/direct-native-producer.py --work DIR --provider sendblue --budget BUDGET_CLI --channel IMESSAGE_SERVER_TS --bun BUN --hermes-python HERMES_PYTHON
# In a second terminal, once DIR/ui.json exists
python3 test/direct-native-receiver.py DIR SIMULATOR_UDID
touch DIR/stop
```

## Distributing a build

1. Use Xcode 26 or later and the iOS 26 SDK or later to archive a signed release. Check the built bundle with `python3 test/inspect-release.py ARCHIVE`, and add `--for-distribution` on a distribution-signed archive to also check its SDK and signatures. Run Apple's Organizer validation before uploading to App Store Connect. [Apple's upload requirements](https://developer.apple.com/news/upcoming-requirements/?id=04282026a)
2. Test on a physical iPhone with development signing or TestFlight. Receive a first card through your provider, approve the source in the original conversation, and check that a later card opens and stays interactive on cellular with the sender offline. Also check Secure Enclave enrollment, forwarding rejection, device replacement and reopening after lock or extension termination.
3. Complete the App Store Connect privacy disclosures for your provider arrangement. Once the listing has its App Store ID, set `appStoreId` and check the install prompt on a phone without the extension.
