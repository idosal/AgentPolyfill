# Discovery and connection approval

Discovery retrieves publisher-controlled documents. Review the destination and the publisher’s identity before connecting a server. The shared discovery parser validates card structure, handles redirects and bounds retrieved content. A valid card describes the publisher’s claims.

The add tool can check an existing entry with `muse mcp get`. It returns a quoted command for you to review and run. Both the agent and the person may have access to a shell under the host’s ordinary permission settings. The handoff alone cannot guarantee who ran the command. Keep the host’s permission policy in force.

Supply credentials directly through Muse. A secret that Muse cannot represent safely causes the handoff to be refused. See [the shared discovery security notes](../codex/SECURITY.md).

## Bundled copy

The Muse host kit reads personal and project settings to check approval and
server conflicts at startup. It also checks saved choices and session claims.
The discovery tool takes its origins only from the permitted owners' lists.
It uses credential-free Fetch with manual redirect handling and confines
catalog and card requests to the selected origin. It neither reads configured
server names nor writes connections. A printed command can point to a different
host named by the card. Review that destination and its headers before running it.
