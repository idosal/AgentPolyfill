# Copilot CLI bundle kit

From `polyfills/<family>/copilot/src/`, import `defineFamily`, `createCopilotBundle` and `runChoice` from `../../../events/copilot/src/bundle-kit/index.ts`. Share the descriptor between the service and its settings command.

```ts
export const files = defineFamily({
    id: 'files', key: 'files', label: 'Files', full: 'mcp-files',
    off: 'MCP_FILES_OFF', marker: 'files', askDefault: true,
    names: {
        copy: 'lib/files', state: 'bundled-files', claims: 'files-claims', locks: 'files-locks',
        start: 'files-start', choices: 'files-choices', notices: 'files-notices', mounts: 'files-mounts'
    }
});
```

Use the manifest’s ask default. Set `offAliases` for additional names of the global switch. State folder names may contain subfolders and must be distinct for each family.

## Installed files

- In `bundle.mjs`, export `const { run, inspect } = createCopilotBundle({ family, moduleUrl: import.meta.url, joinSession, tools, serve })`. Import `joinSession` from `@github/copilot-sdk/extension` in the caller and keep the SDK external to the build. Optional `questionDetail(owner)` explains what enabling the family does.
- In `choice.mjs`, call `await runChoice(family, import.meta.url)`. Install both modules in `family.names.copy` beside `release.json`, e.g. `{ "extension": "files", "host": "copilot", "version": "1.0.0" }`. The `extension` value is `family.marker`.
- Set the plugin manifest’s `extensions` to `"extensions/"`. Put `{ "folder": "lib/files" }` in `extensions/<owner>-<key>/<key>.json`. Both extensions resolve this pointer relative to the plugin root so the copy can move.
- In `extensions/<owner>-<key>/extension.mjs`, import `run` from the installed bundle and exit when `await run()` returns nothing. In `extensions/<owner>-<key>-inventory/extension.mjs`, await `inspect()` from that bundle. Exit for an empty result. Otherwise await `result.finished` and exit unless `result.mounted` is true. Copilot CLI needs experimental mode for extensions.

## Serving owners

`tools(leader, ownerNames, dispatch)` returns Copilot tool definitions. Scope their names to the family and leader. Route each handler through `dispatch(name, args)` so calls wait for startup.

`serve({ session, leader, owners, onStop })` starts the services and returns an async `(name, args) => ToolResult` dispatcher. Each owner has a name (`owner`), stable installation ID (`key`), plugin root (`root`), copy location (`folder`) and service state path (`stateFolder`). Create state there with mode `0700`. Register each service’s cleanup with `onStop`.

Use `await owner.declaredServers()` for current, enabled declarations from that installation. It excludes ambiguous names and bundled launchers of every family. Check `await owner.allowed()` before reusing a connection or acting after a dialog. The caller handles routing, connections, tool results and the family’s per-operation approvals.

## Election and choices

The newest permitted combining copy leads. Ties use ascending plugin name. With `combine: false` or unavailable shared claims, each copy serves its owner under a local lock. The family’s enabled full plugin or any global switch set to `1` suppresses its copies.

`bundle.json` defaults to `family.askDefault` and `combine: true`. Invalid settings require a question and separate service. A terminal question offers “Not now” then “Turn on”. An unanswered copy stays off unattended. Saved off excludes the owner from shared and separate service even when `ask` is false. From the installed copy’s folder, run `node choice.mjs on`, `node choice.mjs off` or `node choice.mjs reset` and restart open sessions. Reset restores the plugin default.

## Server copies

A plain MCP server uses the same descriptor with `copyKind: 'server'` added to the result of `defineFamily`. The owner's Copilot server map declares one `<owner>-<key>` entry with `"type": "local"`, `"command": "node"`, `"args": ["${PLUGIN_ROOT}/<folder>/server.mjs", "--bundled"]` and `"tools": ["*"]`. In a plugin that Claude Code reads too, the entry has no `type` and uses `${CLAUDE_PLUGIN_ROOT}`, which both hosts accept. Claude Code then starts the server as well, so an adapter calls `startedByClaudeCode()` first and lists no tools when it returns true. That folder holds `server.mjs`, `choice.mjs`, the family's Copilot `release.json` and its `bundle.json`.

Import `installedPlugins`, `inventory`, `copilotHome`, `askServerOwner`, `allocate`, `sharedClaims`, `localLock` and `runChoice` from this kit's `index.ts`. Apply the family's global switch, then call `inventory(family, installedPlugins(), home)` and find the member whose folder holds the running server. For an unanswered copy, call `askServerOwner({ family, home, owner, current, select, tell })`. The `current` callback checks that the same installation still asks and is enabled. Supply `select(message, options)` when the client offers form elicitation. The kit checks that the parent Copilot session has an open terminal before calling it. Return the selected option, or `undefined` when the form is unavailable. The kit saves the answer and sends notices through `tell(text)`.

Read the inventory again after a grant. Reserve permitted owners with `allocate` and the shared claims and local locks as in the Server Cards adapter. `choice.mjs` calls `await runChoice(family, import.meta.url)` with the same descriptor.
