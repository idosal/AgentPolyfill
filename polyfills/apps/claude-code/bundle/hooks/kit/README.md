# Claude Code bundled copies

From the Events Claude Code adapter, run `node build.mjs --kit <folder>` to copy this kit into the consuming adapter's `hooks/kit/`. Give the kit a directory of its own. `node build.mjs --kit <folder> --check` compares it byte for byte and exits 1 for a missing, changed or extra file. The ordinary Events build refreshes the generated policy and claims modules.

## Describe the family

Keep the descriptor and layout in a module that the hook and the claims process can both import. For example, a Server Cards copy can use:

```ts
import { defineFamily } from './kit/policy.js'

export const family = defineFamily({
  id: 'server-cards', key: 'cards', label: 'Server Cards', full: 'mcp-server-cards',
  off: 'MCP_SERVER_CARDS_DISABLED', marker: 'mcp-cards-claude-code', askDefault: false,
  names: { store: 'mcp-server-cards/bundle', claims: 'plugins/cards-claims', data: 'mcp-server-cards' },
})
export const layout = { entry: 'cards-bundled.ts' }
```

`names.store` prefixes the owner's saved boolean answer and session-loaded marker in Claude's plugin store. `names.claims` is relative to Claude's configuration directory. `memberData(family, member.data, member.name)` locates family state inside the owner's persistent data directory. Each name can contain multiple path segments. The command ends in `-<key>`, and the first automatic question reserves `.<full>-asked-<owner>` in the owner's data directory. Set the manifest's `settings.ask` to the same boolean as `askDefault`.

Provide a sibling `hooks/bundle-host.ts`. Claude checks engine calls and environment names at their call sites. Export a function that names each switch literally, including each `offAliases` entry if present:

```ts
import type { EngineInterface } from 'claude-code'

export function familyHost($: EngineInterface) {
  return {
    env: { get: async (name: string) => {
      if (name === 'MCP_SERVER_CARDS_DISABLED') return $.env.get('MCP_SERVER_CARDS_DISABLED')
    } },
  }
}
```

Return additional named operations here for capabilities your service needs. For instance, a service can provide a function that calls `$.mcp.connect(server)`. Callbacks receive those operations and the common ones in `BundleHost`. Claude can inspect the underlying calls in each installed family.

## Write the entry and the service

In `hooks/cards-bundled.ts`, create one copy at module scope. Pass the directory of **this entry file**. The names in `toolNames` are the names in the tool definitions, before Claude adds its plugin prefix. Reserve them in the author's plugin.

```ts
import type { On } from 'claude-code'
import { createBundle, registerBundle } from './kit/bundle'
import { family, layout } from './family'
import { start, stop, tools, call } from './service'

const copy = createBundle(family, {
  layout, moduleDir: (import.meta as ImportMeta & { dir?: string }).dir,
  toolNames: ['describe_card'], start, stop, tools, call,
  questionDetail: owner => `Claude Code can then describe the server cards declared by ${owner}.`,
})

export function registerHooks(on: On) { registerBundle(on, copy) }
export function sessionPlugins(names: readonly string[]) { copy.sessionPlugins(names) }
export function register(on: On) {
  registerHooks(on)
  on('engine.*', {}, (_, e, next) => {
    if (next.is('engine.create', e)) sessionPlugins(e.plugins)
    return next(e)
  })
}
```

- `start(host, member, attended)` starts service for one claimed owner. `member.name` and `member.root` identify the declaring plugin, `member.folder` is its loaded copy, and `member.data` is its Claude data directory. A leader receives one call for each owner it serves. Read declarations only from that owner and its copy. Keep the full adapter's approvals for each operation.
- `stop(host, member)` must finish stopping that owner's work before returning. Claude can release one member while others continue. Keep the member table in the service, and use it to route calls and distinguish identical server names.
- `tools(host)` returns the definitions to register once service starts. `call(host, name, event)` handles a registered tool and returns `{ result: string }` or `{ deny: string }`. Other commands and tools continue through the host. Each of the five session, list and prompt handlers has an empty matcher and calls the next handler.
- `questionDetail(owner)` describes the effect of enabling the family in a sentence. The kit supplies the question, both answers, and the command for changing the answer. Optional `statusDetail`, command extensions, prompt callbacks and runtime selection are described by `BundleOptions`. Tool bodies, service processes, declarations and any wake behavior belong to the family.

## Package the copy

Build a Node ESM entry as `dist/claims.js` with `await runClaims(family, layout)`, importing `runClaims` from `hooks/kit/claims.mjs` and bundling both imports. Set `dist/package.json` to `{"type":"module","name":"mcp-cards-claude-code","version":"1.0.0"}` with your family's marker and release version. The default coordinator runs on Node 20 or newer. Supply `runtime(host)` to choose a different compatible executable and arguments.

In-process services keep their claims for the Claude session. For a separate worker that needs to survive a host shutdown while closing, set `layout.workerClaims: true`, pass the owner, serving plugin and `copy.instance` to the worker, and have it call `attachWorker(family, owner, holder, instance)` before serving. List any additional required payload files in `layout.requiredFiles` as paths relative to the copy.

Ship the entry, the family's service and host binding, and these kit files under `hooks/kit/`: `bundle.ts`, `host.ts`, `discovery.ts`, `layout.ts`, `policy.js`, and `policy.d.ts`. The claims module goes into the compiled CLI. Ship the CLI, its package metadata, notices, license and copy README. The manifest tells setup which functions belong to this family:

```json
{"claudeHook":{"file":"{folder}/hooks/cards-bundled.ts","export":"register","as":"serverCards","hooks":"registerHooks","plugins":"sessionPlugins"}}
```

A single module uses `register`. With several modules, the generated entry calls each `registerHooks(on)`, registers one literal `on('engine.*', {}, ...)`, and passes `e.plugins` to each `sessionPlugins` on engine creation. Omit the `.ts` suffix in imports between hook modules to satisfy Claude’s TypeScript checker. The manifest and `hooks.json` name the file with its extension.

## When a copy serves

The family's enabled full plugin or any of its global switches set to `1` takes the copy out of service. The hook looks for its entry under the owner's root, with a limit of 512 entries and six levels of descent. Links, duplicate family entries, uncertain paths or invalid settings require a question and separate service. An absent `bundle.json` uses the family default and allows combining. The Claude reader accepts a regular file up to 64 KiB.

A copy that asks stays off in unattended sessions. An attended session offers **Not now** first and remembers the answer. A saved off excludes the owner even when a question is optional. A person can type `/<owner>-<key> on` or `off`, or `preference` to reopen the enabled question.

Eligible loaded copies with the expected marker elect the newest semantic version, breaking ties by ascending plugin name. A verified leader claims the participating owners before it starts service. `"combine": false` serves only the declaring plugin. Missing inventory or an unverifiable peer leaves each owner eligible to claim itself. Session end stops service before releasing claims.
