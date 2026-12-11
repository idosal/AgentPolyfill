# Mobile Web MCP Apps Gateway

Connect a mobile agent to a remote MCP endpoint and open interactive tool results in the phone's browser. The gateway runs the opening tool once, saves the response and gives the agent model-visible text, an optional preview and a launch link. The browser can replay the original input and result, call approved follow-up tools on the original connection, and send approved context back through the connector.

The gateway implements [stable MCP Apps, 2026-01-26](https://github.com/modelcontextprotocol/ext-apps/blob/87bcdc8cb626d214917f7485595169d1540db61d/specification/2026-01-26/apps.mdx) upstream. The extension identifier is `io.modelcontextprotocol/ui` and the HTML type is `text/html;profile=mcp-app`. It builds on the capture, sandbox and offline rendering code shipped in [PR #43](https://github.com/idosal/AgentPolyfill/pull/43) for [MCP Apps in iMessage](../imessage/README.md).

## Install and try it

Use a repository clone and Node 22.22.2 or later. Chrome is optional for preview generation. From the repository root:

```sh
npm ci --prefix polyfills/apps/imessage --ignore-scripts
npm run build --prefix polyfills/apps/imessage
npm ci --prefix polyfills/apps/mobile --ignore-scripts
npm run build --prefix polyfills/apps/mobile
```

Save this configuration outside the checkout. Use your own hostnames and tool allowlist. For a stdio upstream, replace `url` and `bearerEnv` with `command`, `args`, and optional `cwd` and `env`. Put the required `AGENTPOLYFILL_TOKEN`, and any named upstream or retention secrets, in the process environment. Generate each independently, for example with `openssl rand -hex 32`.

```json
{
  "port": 8765,
  "host": "https://apps.example.com",
  "proxy": "https://apps-proxy.example.com",
  "view": "https://{id}.apps-view.example.net",
  "adapter": "dot",
  "servers": {
    "reports": {
      "url": "https://reports.example.org/mcp",
      "bearerEnv": "REPORTS_TOKEN",
      "tools": ["open_report", "fetch_chart", "update_chart"]
    }
  },
  "retention": {
    "file": "/var/lib/agentpolyfill-mobile/results.sqlite",
    "hours": 24,
    "keyEnv": "MOBILE_RESULTS_KEY"
  }
}
```

```sh
node polyfills/apps/mobile/gateway.mjs /path/to/mobile.json
```

Terminate TLS at your reverse proxy. Route the host, proxy and wildcard View names to the configured loopback port. Install a wildcard certificate for the View namespace and preserve the original `Host` header. The roles for one capture are `apps.example.com` for trusted controls and `/mcp`, `apps-proxy.example.com` for the sandbox proxy, and `<capture-id>.apps-view.example.net` for the untrusted HTML. Serve the View namespace exclusively from the gateway. Distinct loopback origins work for local development.

Expose `https://apps.example.com/mcp` as Streamable HTTP with `Authorization: Bearer <AGENTPOLYFILL_TOKEN>`. Forward `Origin`, `Mcp-Session-Id`, `MCP-Protocol-Version`, and the Streamable HTTP content headers. Disable buffering and retries for MCP requests and set the proxy read timeout to allow the upstream tool to finish. Keep the service single-process per connector identity. Use separate processes, credentials, databases and hostnames for different users or accounts.

If the connector requires OAuth, use a trusted MCP-aware OAuth 2.1 front end for `/mcp`. Publish its protected-resource and authorization-server metadata, validate token audience and scope, and map the allowed account to its own gateway. Have that front end replace the verified OAuth credential with the internal gateway Bearer token, and deny direct public access to the internal listener. Browser launch routes continue to use the fragment claim, so the three browser origins do not depend on login cookies. Deployment and TLS follow the loopback pattern in the [Muse and Grok guide](../../../docs/muse-grok.md#set-up-grok-bot). [MCP authorization specification](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization)

After connecting, ask the agent to call `reports__open_report` and show its launch link. Tap the link within ten minutes, inspect the SHA-256 and any requested external access, then open the view. When the app proposes a reply, review it and choose **Send back to agent**. Ask the agent to call `get_app_context` with the displayed result ID. After a link expires, ask for `reopen_app` with that ID to mint a fresh link.

## Mobile agents

### Grok Bot on iOS and Android

In Grok Bot's connector management, open **Connect apps → Add a custom connector → Remote HTTPS**, publish the gateway endpoint, and enter the Bearer header in the connection settings. Open the result link in the mobile browser. Use the phone's Share Sheet to send the approved result ID back, or use Grok's documented `grokbot://app/v1/prompt?id=<bot-id>&text=<encoded>` link in an owner-configured shortcut to prefill a request to call `get_app_context`. The owner sends the draft. `returnUrl` can link back to a trusted HTTPS Bot page. The optional wake webhook can call an operator-owned Grok routine through a receiver. [Connector setup](https://docs.grok.com/grok-bot/computer-and-apps) · [Deep links](https://docs.grok.com/grok-bot/deep-links) · [Routine triggers](https://docs.grok.com/grok-bot/skills-routines-and-automations#webhooks)

Grok documents inline native `ui://` cards for remote HTTP connectors in its desktop/web workflow, with an 8 MiB HTML limit. The docs list command (stdio) MCP without native cards, inline display only and no documented `ui/update-model-context` support. Native rendering on physical mobile devices remains unverified here. Use the gateway for mobile browser views or when your upstream is stdio. [Grok MCP support](https://docs.grok.com/grok-bot/mcp.md)

To stand down where Grok renders the publisher natively, remove the gateway connector and connect the original remote MCP endpoint. For command-only tools or a native host that supports stdio directly, the gateway also has a byte-for-byte stdio passthrough. Configure the host to run the following command in place of its gateway connection. Grok's documented restriction on stdio cards still applies.

```sh
node polyfills/apps/mobile/gateway.mjs /path/to/mobile.json --stdio-passthrough reports
```

### Meta Muse Personal Agent on iOS, Android and WhatsApp

Open **Settings → Connectors** to review connections. Ask Muse to create a Custom Connector for the gateway's remote HTTPS MCP URL, and enter authentication through the connector's setup flow. Use the OAuth front end if your flow offers OAuth instead of custom Bearer headers. Availability of remote MCP in a given Personal Agent account needs a live check. [Meta connector setup](https://www.meta.com/help/superintelligence/1687253048996149/)

Set `adapter` to `"muse"` and optionally enable `preview` for a snapshot beside the launch link. In the Muse app or its WhatsApp conversation, open the link in the mobile browser. After browser approval, use `get_app_context` in the originating agent. Setting `whatsapp` to `true` offers **Draft WhatsApp reply**, containing the result ID and a request to call that tool. You select the recipient and tap Send in WhatsApp. [Muse channels](https://ai.meta.com/muse/)

### ChatGPT Dot on iOS, Android, Slack and Dotmail

Set `adapter` to `"dot"`. Create the remote HTTPS custom MCP server in **ChatGPT web → Plugins → Add custom MCP server**, with the workspace permissions and authentication your account supports. OpenAI documents custom MCP connection setup on web. Verify that the published plugin appears among the Dot's allowed app connections before relying on it in the mobile app or on its cloud computer. [ChatGPT custom MCP servers](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt) · [Dot workspace app access](https://help.openai.com/en/articles/20001554-managing-dots-in-chatgpt-workspaces)

Enable encrypted retention for background work. When the Dot writes a delayed notification, have it call `reopen_app` immediately before composing the link and include the result ID. When you open an older notification, ask the Dot for a fresh link using that ID. Return approved context in chat or a private Slack conversation by asking it to call `get_app_context`. You can email the same instruction from the owner's account to the Dot's `@dotmail.com` address or assigned workspace subdomain. [Dot channels](https://learn.chatgpt.com/docs/dots/channels)

An optional wake receiver can publish an MCP Events signal to a separately configured listener or relay the result ID through an authorized Dotmail or Slack workflow. The receiver owns delivery and account routing. If a Dot later negotiates stable `io.modelcontextprotocol/ui` natively and meets your needs, remove the gateway connection and use the publisher directly.

## How it works

1. The connector exposes the allowlisted model-visible tools as `source__tool`. The gateway advertises stable UI support upstream over stdio or Streamable HTTP, reads the linked resource before dispatch, checks the HTML type and SHA-256, and applies the publisher hash policy if configured.
2. The opening call captures its arguments, complete result and HTML. Model-visible app results contain public text and the launch information. The complete result, including `structuredContent` and `_meta`, is sent to the sandboxed View after initialization. Ordinary non-app tools keep their public structured output.
3. The browser removes the secret from the URL fragment and exchanges it in a same-origin POST for an in-memory Bearer. The one-time claim is consumed atomically. The trusted host lets you review the app's source, HTML digest, static warnings and allowed external domains before the proxy mounts the HTML.
4. Live requests use the original upstream connection. The gateway filters app-visible tools independently and checks the reviewed descriptor again at dispatch. A retained result can open after a restart. Upstream follow-ups resume only while that original live connection exists.
5. `ui/update-model-context` and `ui/message` create review tickets for the exact proposed data. An approved reply becomes visible to `get_app_context` and supersedes the previous reply for that result. The return tool is an ordinary MCP connector operation outside the Apps extension.

## Settings

| Setting | Behavior |
| --- | --- |
| `servers.<source>.tools` | Required tool allowlist for both the agent and the app. The original declarations still control model and app visibility. |
| `servers.<source>.allowedHashes`, `blockedHashes` | Optional SHA-256 lists from the shared capture code. |
| `followups` | `"review"` (default) asks before each app tool call and resource read. `"off"` disables upstream app requests. |
| `servers.<source>.autoReadOnlyTools` | Explicit allowlist of app-visible tools approved for automatic calls in review mode. A tool must also declare `readOnlyHint: true`. Leave empty for review on every call. |
| `retention` | Omit for 30 minutes in memory. A private file, 1–168 hours and a 32-byte hex key allow encrypted reopen after restart. The live upstream connection and the browser authorization each last at most 30 minutes. |
| `preview` | `true` attempts an offline Chromium thumbnail. Enable this only for publishers whose rendered pixels can be shared with the model. The link is returned if Chrome or a complete offline rendering is unavailable. |
| `returnUrl`, `whatsapp` | Optional trusted HTTPS return link and, in Muse mode, an optional WhatsApp draft. |
| `wake` | Optional `{"url":"https://receiver.example/hook","tokenEnv":"MOBILE_WAKE_TOKEN"}`. After approval the gateway posts `event`, `adapter`, result `id` and the Apps `method` once. Raw context, browser tokens and opening arguments stay on the gateway. Delivery is best effort. |

## Limits and security

- A launch URL is a short-lived bearer invitation. Someone who sees it before the recipient can claim it first. After claim it cannot be reused from the chat transcript, a screenshot, or browser history. The fragment is absent from the HTTP request and referrer. Keep Authorization headers and claim POST bodies out of proxy logs. Protect the random frame paths as well.
- This service is single-operator. Chat threads using the same connector are within the same trust boundary. A result ID plus connector authorization can retrieve a newly approved reply or mint a fresh link. A duplicate MCP request ID is refused within its transport session. A different ID or a new session can represent a fresh model invocation, so avoid connector retries that generate a new ID after ambiguous upstream delivery.
- The service bounds request bodies, HTML to 8 MiB, context to 4 KiB, and approval tickets to 90 seconds. It retains up to 128 captures within a 96 MiB budget. Rotate the connector token or retention key to revoke saved access. Host or upstream security config changes can also invalidate saves.
- The sandbox denies device permissions, top-level navigation and worker registration. External HTTPS resource destinations and HTTPS/WSS connection destinations require explicit consent and are scoped by CSP directive. Warnings cover declared refresh and embedded object content. A trusted HTTPS deployment with script-enabled iframes is required. Apps that rely on third-party cookies, browser identity or unsupported WebView features can lose functionality.
- Display modes are inline and an in-page fullscreen mode with trusted chrome. Context return supports user-role text and structured model context. Opening in a new tab or handing off to another app depends on the browser container. When a WebView strips fragments or blocks the cross-origin frames, open the original link in the system browser or get a fresh link.
- The gateway handles completed tool calls. It offers conversation return tools and an optional webhook outside the Apps extension. It does not register itself with a host marketplace. Disable it by removing the connector and stopping the service.

## Conformance and development

See [host conformance](HOST-CONFORMANCE.md) for tested protocol paths and outstanding physical device and account checks.

From the repository root after installation and build:

```sh
node --test polyfills/apps/mobile/test/*.test.mjs
MOBILE_TEST_CHROME=1 node --test polyfills/apps/mobile/test/*.test.mjs
node --test polyfills/apps/imessage/test/*.test.mjs
npm ci --prefix tools/formal-verification --ignore-scripts
node tools/formal-verification/run.mjs apps
```

For the independent conformance View, install `mcp-apps-conformance@0.1.2` in a temporary directory and set `MOBILE_ALPIC_BIN` to its `node_modules/.bin/mcp-apps-conformance` executable when running the tests. The test uses the published server over stdio and drives the View in mobile-emulated Chrome.
