# Muse Events security

A bundled server connects to MCP services declared by participating native plugins. Muse must report an active installed package, an enabled server, a trusted definition hash and the installed package digest. The copy also requires approval of the corresponding Events server and delivery hooks. An unavailable host inventory or enterprise policy check leaves the copy inactive. Project overrides, configured aliases, selection, exclusions, ambiguous tool prefixes and the full adapter's transport restrictions apply.

The copy does not open personal MCP connections, use saved publisher login grants, accept publisher-supplied headers or import arbitrary MCP manifests. A stdio service runs with the declaring plugin's installed paths and data directory. A plugin's server and its event payloads are outside the trust boundary. A notification grants no authority to take action on that data.

Combining lets the elected plugin's code connect to each participating publisher and handle its confirmations, state and delivery. Each owner runs in a separate worker with its own settings. Workers share the operating system account. Package approval is the person's trust decision. Claims coordinate cooperating copies. They cannot protect the account from malicious plugin code.

Set `{"combine":false}` in the copy's `bundle.json` to keep that owner's service and state handling with its own copy. The full plugin takes precedence over both modes. The terminal setup phrases change only the named plugin’s answer. The prompt hook consumes a recognized phrase before the model sees it. A bundle never starts a watch merely because its owner enabled Events. Recurring watches and immediate alerts require the person's session-bound typed confirmation.

Combined service uses a private `events-claims` directory under the Muse data root. The coordinator checks POSIX ownership, permissions and process liveness. It rejects macOS extended ACLs on the claim directories. If the store is unavailable, each permitted copy serves only its declaring plugin. Both modes require an exclusive SQLite lock in the declaring plugin's session data. Use local storage with trustworthy parents and a shared PID namespace. PID reuse with indistinguishable start times can delay recovery of a shared claim.

A live monitor discloses its loopback WebSocket only through its tool result and accepts one attachment. Its wake carries the source name. The publisher payload stays in the declaring plugin's data directory and its read tool.
