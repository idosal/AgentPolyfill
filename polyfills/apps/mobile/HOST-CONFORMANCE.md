# Mobile Web MCP Apps host conformance

The upstream target is stable MCP Apps (`io.modelcontextprotocol/ui`), specification 2026-01-26 at revision `87bcdc8cb626d214917f7485595169d1540db61d`. The MCP client is the gateway and the browser is the Apps host. The cloud connector sees ordinary MCP tools and a browser link. [Pinned specification](https://github.com/modelcontextprotocol/ext-apps/blob/87bcdc8cb626d214917f7485595169d1540db61d/specification/2026-01-26/apps.mdx)

| Specification area | Implementation and local evidence |
| --- | --- |
| Capability negotiation, app resource discovery and HTML | Upstream initialize advertises the UI extension and its stable MIME type. Linked `ui://` resources are read even when absent from a catalog. The shared iMessage capture accepts text or base64 HTML, bounds bytes, applies optional hash lists, and computes the digest before dispatch. The mobile wire test checks the capability and observes `resources/read` before a single `tools/call`. |
| Input, result and lifecycle | AppBridge sends completed arguments, then the full captured result, after `ui/notifications/initialized`. An explicit close sends teardown and waits up to two seconds for the View to acknowledge. A page killed by the OS can only rely on the grant's expiry. Covered by Alpic's lifecycle probes, a local Chrome View and the encrypted reopen test. |
| Visibility and scoped requests | Missing visibility allows both contexts. Catalog and dispatch independently filter `model` and `app`. Follow-ups stay on the captured stdio or Streamable HTTP session and recheck the descriptor before dispatch. Declined, expired and superseded tickets are rejected. Covered by the wire tests and the Alpic proxy and visibility cases. |
| Sandbox ready handshake and isolation | The trusted host, sandbox proxy and HTML use three origins. The proxy receives raw HTML over the handshake, verifies its hash, and serves the original bytes behind the reviewed policy. Source window and origin both bind the message transport. The View origin is dedicated to a capture in production. Covered by HTTP header checks and Alpic's automated and host-assisted sandbox checks. |
| CSP and permissions | Trusted chrome shows the capture source, SHA-256, limited static warnings and effective declared access. An open without external access applies restrictive defaults. Enabling access applies directive-specific sources, filtered to HTTPS and WSS where applicable, plus explicitly declared blob frames. Device permissions are denied. Covered by header tests and Alpic CSP probing. |
| Host context and display | The host reports mobile platform, touch/hover, viewport, language, time zone, dynamic light/dark styles and inline/fullscreen support. Fullscreen retains trusted controls and requires the View to declare support. Unsupported mode requests return the current mode. Covered by the local Chrome interaction and the Alpic context, sizing and display checks. |
| Opening links, messages and model context | `ui/open-link` opens HTTP(S) from the trusted host following a user click. `ui/message` supports user-role text and `ui/update-model-context` supports text or structured data up to 4 KiB. A positive review exposes the reply through ordinary connector tools. With native chat insertion absent, the connector retrieves the approved content on a subsequent turn. Browser and wire tests cover the decision gates. |
| Claim, retention and replay | Fragment claims expire, are used once and are exchanged for distinct in-memory Bearers. Reopening the encrypted saved result after restart needs a fresh claim and sends the original completed result. The new session exposes only the capabilities that are still available. Node tests exercise races and expiry. Everystate checks the bounded claim, dispatch and consent invariants with a replay control, positive witness and production trace. |

## Verification on this branch

The independent [Alpic MCP Apps conformance server 0.1.2](https://github.com/alpic-ai/mcp-app-conformance) was used unchanged over stdio. Mobile-emulated Chrome passed its 22 automatic cases and two host-assisted cases for iframe sandbox flags and theme changes. The gateway's own mobile Chrome test covers fragment removal, touch context, fullscreen, approved/declined context return, a clicked external link and closing the View. The core Node tests exercise the connector and the three browser origins over loopback HTTP. No account login or model was needed for these runs.

The Everystate model bounds one opening request ID and result, one pending review, and two clock increments. Its invariant run explored 67 distinct states. The replay mutation violated `OneClaimPerIssue` as expected. The witness reached an approved reply, and the production trace matched the model through encrypted reopen.

The gateway implements a completed-result profile. Picture-in-picture, partial input streams, file downloads, device grants, upstream subscription delivery and native chat insertion remain outside this profile. Browser link handoff and suspend or resume behavior depend on the platform.

## Live checks remaining

| Host | Device and account checks |
| --- | --- |
| Grok Bot | Install the remote HTTPS connector. On signed-in iOS and Android, check snapshot and URL rendering, launch in the in-app or system browser, test return by Share Sheet or the draft deep link, and confirm native stand-down on a supported surface. Test webhook return only if configured. |
| Meta Muse Personal Agent | Provision the Custom Connector and validate the authentication flow. On iOS, Android and WhatsApp, check the reply block, fragment preservation, external-access consent and an approved `get_app_context` return. Test the optional WhatsApp draft in the intended account. |
| ChatGPT Dot | Create the custom app on ChatGPT web and confirm the Dot can use it. On iOS and Android, open a foreground result and refresh an hours-old background result from the retained capture. Verify context pickup through ChatGPT, Slack and Dotmail in a private signed-in workflow. Test the optional wake receiver if configured. |

Physical iOS and Android devices, SFSafariViewController, Chrome Custom Tabs, vendor WebViews, OAuth deployment, and the live accounts above were outside the local run.
