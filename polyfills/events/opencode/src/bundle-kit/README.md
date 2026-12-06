# Bundled copies in OpenCode

Build two standalone ESM entries. In each one, construct the kit with the same family and that entry's own `import.meta.url`.

```ts
import { createOpenCodeBundle, defineFamily } from '../../../events/opencode/src/bundle-kit/index.ts';

const family = defineFamily({
    id: 'files', key: 'files', label: 'Files', full: 'mcp-files-opencode',
    off: 'MCP_FILES_OFF', marker: 'mcp-files-opencode', askDefault: false,
    names: { copy: 'vendor/files', state: 'mcp-files/bundled', choices: 'choices', owners: 'owners' }
});
const kitFor = (moduleUrl: string) => createOpenCodeBundle(family, {
    moduleUrl,
    explain: owner => `OpenCode can then offer file tools for ${owner}'s servers.`
});

// In the server entry, supply the family's namespace description, tools and executor.
export const withFiles = kitFor(import.meta.url).withServer({ description, tools, serve });

// In the terminal entry, export the kit's terminal wrapper.
export const withFilesTerminal = kitFor(import.meta.url).withTerminal;
```

Point the manifest's `.` and `./tui` module entries at these factories. Each wraps the previous export with the owner's distinct server plugin id. The previous terminal export is optional. Use the manifest's default folder for `names.copy`. Ship `version.json` beside the modules with the family's marker and release, e.g. `{"name":"mcp-files-opencode","version":"1.0.0"}`. A missing or mismatched marker skips the copy and still runs the owner's setup. For an embedded marker, pass `release: { name, version }`.

**Serving owners.** The kit registers the elected tools under `<key>_<first 20 hex digits of sha256(owner id)>`. The caller supplies tool names, schemas, descriptions, routing and the family's normal permission checks. Its `serve(scopes, toolName, input, call)` returns text or an OpenCode tool result. Each scope supplies the exported `id` (also `owner`), package `name`, package `root`, copy `folder`, state folder `base` and elected `namespace`. Older registry members may lack package paths. Read `scope.servers.table()` for the owner's effective MCP transports and skipped servers. Only transports introduced by the owner qualify. OpenCode copies register tools independently of the owner's MCP declarations.

Check `scope.active()` after a wait before acting. For a persistent runtime, pass `start(ctx, env, scope)` to `withServer` and use `await scope.service()` in the executor. The kit starts it once per owner and calls its `stop()` when ownership ends. Optional `environment(owner)` supplies its environment and `resume(base)` identifies saved work to restore after location activation.

**Election and consent.** The newest permitted combining copy serves all combining owners, with ties in plugin id order. A copy with `"combine": false` serves separately. The full plugin calls `await kitFor(import.meta.url).fullStarted(ctx)` at setup and calls the returned function at cleanup. Either this marker or an active inventory entry for `family.full` makes this family's copies stand down.

The family off switch and any `offAliases` disable its copies when set to `1`. Setting `options.off` to `true` disables every family in that plugin. Set `options[family.key].off` for this family alone. When `bundle.json` enables `ask` (default `family.askDefault`), a local interactive terminal asks once. An unanswered copy that requires consent stays off unattended. The palette entry **Change `<Family>` for `<owner>`** changes the answer for either ask setting. A saved off also excludes the owner from combined service.

Election and runtime ownership are shared in memory per family and host location. Under OpenCode's data directory, `<names.state>/<names.choices>/<owner hash>/` holds the answer and dialog lock. `<names.state>/<names.owners>/<owner hash>/` holds runtime state. Each folder name can contain subfolders. The optional `stateEnv` names an environment variable overriding the state root.
