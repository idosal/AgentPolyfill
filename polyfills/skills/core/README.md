# Skills core

The client side of the MCP Skills extension
([SEP-2640](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/2eb3a8e345aaee53461a3c5c5f6900659d3ecb27/seps/2640-skills-extension.md),
Final) that doesn't depend on a host. The adapters share it:

- [`../codex`](../codex/): `mcp-skills` for Codex, a plugin;
- [`../pi`](../pi/): `mcp-skills` for Pi, an extension;
- [`../opencode`](../opencode/): `mcp-skills` for OpenCode, a plugin;
- [`../hermes`](../hermes/): `mcp-skills` for Hermes Agent, a plugin that runs
  the Codex form's client logic over this core.

| File | What it is |
|---|---|
| [`src/skills.ts`](src/skills.ts) | The extension's logic and nothing else: which servers may be asked, what a valid entry is, what is verified and when, what a loaded skill may read, and the held entry. It does no I/O of its own: it talks to a server through the `Wire` interface. |
| [`src/wire.ts`](src/wire.ts) | A connection of the polyfill's own to one MCP server (MCP SDK 2.4.0), bounded and patient. It reports the capabilities exactly as the server sent them. Each adapter says which client it is. |
| [`src/untrusted.ts`](src/untrusted.ts) | Errors in the polyfill's own words, one-line server text, and secret scrubbing. |
| [`src/upstream.ts`](src/upstream.ts) | How to reach a server, as an adapter read it from its host's configuration. |
| [`docs/sep-2640-client-rules.md`](docs/sep-2640-client-rules.md) | Every client rule of SEP-2640 with its id and text. Each adapter's `docs/conformance.md` says, by these ids, what that adapter does about each one. |
| [`test-fixtures/`](test-fixtures/) | What the adapters' tests share: a Skills server written by hand from the SEP, which shares no code with `src/` and serves whatever a scenario file says ([`fixture-skills-server.ts`](test-fixtures/fixture-skills-server.ts)), and builders for skills with correct digests ([`harness.ts`](test-fixtures/harness.ts)). They import nothing that needs installing. |

Nothing here is installed on its own. Each adapter's build bundles `src/` into
that adapter's plugin folder, which then runs with no imports from outside it.
The rules are tested through the adapters (`npm test` in the Codex and Pi
folders goes through them rule by rule; OpenCode's tests run the bundled
plugin in OpenCode), against the hand-written server in `test-fixtures/`.

The Claude Code adapter was retired when Claude Code added native MCP Skills
support in beta. The [former adapter and its tests](https://github.com/idosal/AgentPolyfill/tree/ed2279a6a2979b90a3bb1a8673f34ee92cac87f6/polyfills/skills/claude-code)
are available in the repository history. The shared
[test harness](test-fixtures/harness.ts), [fixture Skills server](test-fixtures/fixture-skills-server.ts),
and [SEP-2640 client rule reference](docs/sep-2640-client-rules.md) moved here
from that adapter.

```bash
npm ci
npm run typecheck
```

## Options a bundled copy passes

Pass the owner's server table to the Codex shared `App` as `table`. The app connects only to
entries in that table. With `stateHome`, pass any fields of `Identity` from
[`src/identity.ts`](src/identity.ts) once as `identity`. The app and its MCP server use the
same names. An adapter that opens its store first can use `Store.inHome(stateHome, identity)`
and pass that store to the app. Omitted fields use `DEFAULT_IDENTITY`.

| Fields | What they name |
|---|---|
| `pluginName`, `serverTitle`, `clientName` | The MCP server in tool instructions, its display title and the client that contacts publishers. |
| `skillPrefix`, `stubFolder` | The prefix in a listed skill's ID and the folder under `stubHome/.agents/skills`. |
| `stateFolder`, `approvalsFile`, `serversFile`, `settingsFile`, `logFile` | The folder under `stateHome` and its approval, server history, settings and log files. |
| `listSkills`, `loadSkill`, `readSkillFile`, `listSkillDirectory` | The four tool names used in registration, dispatch and guidance. |
| `serverDescription` | The description of the server argument for loading a skill and reading its files. |

Give each group its own `stubFolder` and `stateFolder`. Pass `canWriteStubs` as a boolean or a
function that checks the writer claim. For direct callers, `stubRootOf(home, identity)` returns
the path and `syncStubs(root, listing, { identity, canWrite })` checks the claim. The default
is true. `stubNames` and `renderStub` also accept the identity when an adapter renders a listing
itself. `toolsFor(identity)` returns the matching MCP tool definitions. With an explicit claim, sync
leaves pre-existing unmarked folders alone. On stand-down the app calls `removeStubFolder(root, canWrite)` while it still holds the claim. Removal returns
true only when it removes a folder marked by this writer.

`skillsOff(env)` checks both `MCP_SKILLS_DISABLED` and `MCP_SKILLS_OFF` for the value `1`.
[`mergeServerTables(members)`](src/upstream.ts) takes an array of `{ owner, table }` pairs.
Its `table` keeps unique names and qualifies repeated names as `owner/name`, including skipped
declarations. `sourceOf(presented)` returns `{ owner, name }` or `undefined`. If two entries
still have the same presented name, the merge fails.
