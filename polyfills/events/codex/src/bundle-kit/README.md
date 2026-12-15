# A bundled copy on Codex

From `polyfills/<family>/codex/src/`, bundle this import into the helper with esbuild for Node. The kit reads no inventory or state at import time.

```ts
import { choiceForm, createBundleKit, defineFamily } from '../../../events/codex/src/bundle-kit/index.ts';

const family = defineFamily({
    id: 'files', key: 'files', label: 'Files', full: 'mcp-files', off: 'MCP_FILES_OFF',
    marker: 'mcp-files-codex', askDefault: true,
    names: { choices: 'bundled-files', claims: 'files-claims' }
});
const kit = createBundleKit(family, {
    findCodex, launcherEnv: [], directChoiceVersion: '1.0.0'
});
```

Use the manifest's ask default and the first version that accepts the direct settings command. Supply the adapter's `findCodex(env)`, returning `{ command, args }` or `undefined`. List extra launcher environment keys that must match before combining. The kit already compares `CODEX_HOME`, `HOME` and `PATH`. State folders may be nested under the Codex home.

## Starting the helper

Declare `<owner>-<key>` with command `node`, cwd `.` and arguments `["./lib/<family>/helper.js", "--bundled"]`. Put `package.json` beside the helper with `name: family.marker` and the copy's semantic version. Forward `CODEX_HOME`, the family's off switch and aliases, and the variables the adapter needs.

For a settings command, await `kit.accountElection(entry, home, env)` before writing a choice. For MCP, pass the input and output from `kit.bundleStreams(entry, home, env, version)` to the transport. Local marketplace checks run offline. When an account copy on disk could affect the election, the transport answers the handshake with an empty catalog while Codex verifies it. An independent local copy serves its verified tools immediately. If Codex later confirms an enabled full plugin, the local copy withdraws its tools and cancels outstanding requests. Codex 0.172 refreshes an open thread's tool list when `features.mcp_tool_list_changed` is enabled.

Call `kit.handleChoiceCommand(entry, home, env, process.argv.slice(2))` before starting MCP, using the helper's real absolute path. Print returned text and exit. Report exceptions to stderr with a failure status. The person runs `node "<installed helper>" --choice on|off|reset` (choose one setting). The answer follows this family's `name@marketplace` across versions. Reset restores the plugin default in new sessions.

Activate bundled service only for `codex-mcp-client` when passed `--bundled` or when `kit.requiresBundle(path)` identifies the entry or launcher as a copy. Call `await kit.sweepClaims(home)` at startup.

## Serving a call

1. Call `kit.bundlePlan(entry, home, env)`. An absent plan or empty `members` means idle. Codex refuses its plugin listing when it cannot load one configured marketplace. The kit then lists the plugins of each plugin-cache folder by name. A copy has no plan when Codex gives no plugins for the folder that holds it or for one that holds files of the full plugin, and the kit names those folders once on stderr and in the settings command's error. A copy also has no plan when the listings by name leave out its plugin, when one of them gives no answer, or when the cache has more than 64 folders, and the kit says once on stderr that Codex cannot list its plugins. A peer whose files lie in a folder Codex gave no plugins for is left out of combined service. The family's enabled full plugin or any global off switch set to `1` stops the copy. A saved off excludes the owner from shared service too. A missing `bundle.json` uses the family's ask default and permits combining. Invalid settings require permission and separate service.
   Overlapping starts of the same installed publisher can share a short-lived local plugin list in a private directory under the Codex home. Only the plugin name, marketplace, version and installed and enabled flags are shared. Sibling processes can also reuse a positive match for the same helper declaration in the flat plugin cache. The key includes the parent process, launcher, environment, configuration and authentication file metadata. Negative or uncertain matches, stale results and project overrides require a new CLI read. Each copy still verifies publisher permissions, account state and upstream transports independently.
   A plan marked `omitted` has no eligible upstream according to the publisher's capability file. Leave the catalog empty and keep the transport available for repeated host status checks.

2. The newest eligible copy leads, with ties decided by ascending plugin name. A separate or pending copy serves only its owner. Uncertain peer inventory or conflicting launcher controls fall back to the owner. Construct `new kit.ServiceClaims(home, plan.owner.id)` once. For each verified thread UUID call `acquire(thread, ids, Boolean(plan.follower || plan.wait))`, passing only the owner's ID on a follower and all planned IDs otherwise. Serve only returned IDs. Use `elsewhere(thread, id)` to identify an existing holder. Events and Server Cards hide a backup only when the leader is present and Codex confirms the explicitly configured `mcp_tool_list_changed` feature. If that leader exits, its backup advertises tools again.
3. For `plan.pending`, create one gate with `kit.pendingChoice(kit.choiceFile(home, owner.id), owner.name, entry, explanation)`. Describe what enabling the family does in one sentence. On each claimed call, await the gate with call metadata, optional `ask(message)` and optional notice callback. Return any denial text as an error. An undefined result permits service. Only user or composer turns with form support can prompt. Send `elicitation/create` with `choiceForm(message, modernForm)` and return its result. Use the modern form from protocol 2025-11-25. Resolve with undefined on cancellation of the call, disconnection or a 30-second timeout. “Not now” comes first. Refusal or user dismissal saves off.
4. Await `plan.loadRows()` before using publisher transports. A group with distinct stdio publisher names uses effective per-server lookups. Repeated names need the full effective inventory so both matching publishers retain their scopes. Codex may contact HTTP servers to check sign-in state. Keep this check outside the MCP handshake and after any required permission. Call `kit.pluginServers(home, env, personal, member, plan.rows)` for each permitted, claimed member. The personal table reserves names and HTTP endpoints. Passing the member scopes discovery to its effective declarations and excludes copy launchers of every family. Omitting the member is for full-plugin discovery. After a refused listing, the plugin rows read for the plan also answer for `plan.rows`, and an HTTP server that a plugin cached under a refused marketplace declares too is left out. When a member has a `defaultEntry`, use it with `kit.onNotice(member.name, member.defaultEntry)` for its settings command.

The caller supplies MCP transport, tool registration, session routing, upstream connections, host approvals and shutdown. Keep each owner's runtime state, environment and credentials scoped to that owner.
