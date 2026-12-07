# A bundled copy for Muse Code

Import `defineFamily` and `runMuseBundle` from `polyfills/events/muse/src/bundle-host.ts`. That entry supplies Muse inventory and stdio. Bundle the following call into the family's launcher. Here `serveFiles` is the family's function and `version` is its compiled-in release version.

```ts
import { fileURLToPath } from 'node:url';
import { defineFamily, runMuseBundle } from '../../../events/muse/src/bundle-host.ts';

const family = defineFamily({
    id: 'files', key: 'files', label: 'Files', full: 'mcp-files',
    off: 'MCP_FILES_OFF', askDefault: true, marker: 'files-bundle.mjs',
    names: { copy: 'lib/files', data: 'mcp-files', claims: 'files-claims' }
});
await runMuseBundle(family, {
    executable: fileURLToPath(import.meta.url), version, tools: ['list_file_tools'],
    description: owner => `Muse Code can then list file tools from ${owner}'s servers.`,
    serve: serveFiles
});
```

**Declare two capabilities.** In the owner's native manifest, append a stdio MCP server with ID `<key>-copy` and command `["node", "{folder}/<marker>", "--<key>=<version>"]`. The marker is the launcher's basename and ends in `-bundle.mjs`. Muse records the version in the approved command. Use `names.copy` as the default folder. The kit follows the installed declaration when the author relocates it.

Append an unfiltered `UserPromptSubmit` hook with ID `<key>-copy-prompt` and command `["node", "--disable-warning=ExperimentalWarning", "{folder}/<key>-prompt.mjs", "--<key>=<version>", "--prompt"]`. The prompt module imports the launcher, for example `import './files-bundle.mjs';`. Put optional `bundle.json` beside them. Additional family hooks use the same naming and command pattern. Declare their suffix, event and optional local tool name in `hooks`. The kit checks Muse's approval of the server and every required hook before admitting an owner.

**Serve the claimed owners.** `serve(scopes, session, release)` receives a nonempty array. Each scope gives the native plugin ID in both `owner` and `id`, the installed plugin `root`, the resolved copy `folder`, Muse's plugin `dataDir`, the family's private `state` folder and its declared `servers` keyed by `plugin:<owner>:<server>`. When inventory leaves out a plugin or server, `skipped` gives its name and the reason. A family with a text discovery tool can set `listing` to its tool name to include these reasons in its answer. Read any author lists from that owner's `folder/bundle.json`. The kit excludes copy launchers, unapproved capabilities and servers shadowed by personal or project settings.

Return a service with `instructions`, `tools()`, `call(name, args, meta)` returning `{text, isError?}`, and `close()`. The kit lists and dispatches only names in the supplied tool list. A family that needs its own MCP handshake or result format can return `{listen, close}` instead. Its `listen({name, title, version, tools, onClose})` publishes those tool names through the family's transport and calls `onClose` when it disconnects. Keep tool approvals, owner routing, family-specific hooks and shutdown in the service. Call `release(id)` only after an individual owner stops serving. The kit releases all remaining claims after `close()`.

**Election and consent.** Copies stand down beside the enabled `full` plugin. Among permitted copies with `combine: true` (the default), the newest semantic version claims the group, with ties going to the first plugin ID in string order. A separate copy serves its own plugin. If the leader cannot claim an owner, that owner's copy can take over. Without private shared claims, service stays local to each owner.

Muse has no question dialog. When `ask` is true, the prompt hook asks once in a terminal session and saves the answer in `<dataDir>/<names.data>/bundle-choice`. An unattended session leaves an asking copy off. Type `<key> help`, `turn on <key> for <plugin>` or `turn off <key> for <plugin>`, then open a new session. An explicit off also applies to automatic and combined copies. With one family, decline with `not now for <plugin>`. When an owner carries several families, the notice names the decline phrase for each.

Set the family's off key or an `offAliases` key to the string `"1"` in `<plugins>/data/<full>/settings.json` for every copy, or in `<state>/settings.json` for one owner. Muse can strip the launching environment, so the kit checks these files as well. Per-session claims live under `<XDG data>/muse/<names.claims>`. Both state names may contain nested folders.
