# Discovery and connection approval

Discovery retrieves publisher-controlled documents. Review the destination and the publisher’s identity before connecting a server. The shared discovery parser validates card structure, handles redirects and bounds retrieved content. A valid card describes the publisher’s claims.

The add tool can check an existing entry with `muse mcp get`. It returns a quoted command for you to review and run. Both the agent and the person may have access to a shell under the host’s ordinary permission settings. The handoff alone cannot guarantee who ran the command. Keep the host’s permission policy in force.

Supply credentials directly through Muse. A secret that Muse cannot represent safely causes the handoff to be refused. See [the shared discovery security notes](../codex/SECURITY.md).

## Bundled discovery

The copy accepts only origins declared by approved, participating plugins. Each lookup stays on the selected origin. It refuses redirects and URLs with user information. Registry links appear as text. The copy sends no search words to registries. A checked card can supply a quoted Muse command for the person to review and run.

The discovery tool has no configuration store. The Muse kit checks installed capabilities and approvals, and records the plugin’s answer and session claims in Muse’s data folders. See the [per-plugin controls and data locations](bundle/README.md).
