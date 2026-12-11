# A bundled copy for Pi

Bundle `registerPiBundle` into the extension the owner lists in `package.json` under `pi.extensions`. Pass Pi, the loaded file path and your family’s options. For example, a Files extension can use the following entry point. Supply the package name that the full extension installs under on Pi.

```ts
import { fileURLToPath } from 'node:url';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { defineFamily, registerPiBundle } from '../../../events/pi/src/bundle-kit/index.ts';
import * as piConfig from '../../../events/pi/src/pi-config.ts';
import { serveFiles } from './files-tools.ts';

const family = defineFamily({
    id: 'files', key: 'files', label: 'Files', full: 'mcp-files-pi',
    off: 'MCP_FILES_OFF', marker: 'mcp-files-pi', askDefault: false,
    names: { copy: 'vendor/files', choices: 'mcp-files-pi-choices', state: 'mcp-files-pi/bundled' },
});

export default function bundled(pi: ExtensionAPI) {
    registerPiBundle(pi, fileURLToPath(import.meta.url), {
        family, piConfig, toolNames: ['list_file_servers', 'call_file_tool'], serve: serveFiles,
    });
}
```

Ship `bundled.js` and a UTF-8 `version.json` beside it, for example `{"name":"mcp-files-pi","version":"1.2.0"}`. Its name must match `family.marker`. The owner declares the exact entry path and may relocate the whole folder. Passing the owner's package directory selects `family.names.copy/bundled.js`. Set `askDefault` to the manifest’s default. The optional `explain(owner)` returns a sentence for the question about what enabling the family allows.

Pi’s first loaded copy coordinates the session. The newest permitted version serves the combined owners. Equal versions use package name order. A copy with `"combine": false` in its adjacent `bundle.json` serves its owner separately. Election uses Pi’s event bus. The state folder is `<agentDir>/<names.state>/<id>/`. Dialogs claim the owner’s choice folder while they are open.

`serve(owners, context, prefix)` runs on the elected copy. Each scope supplies a disambiguated package name, stable installation ID, canonical plugin root, copy folder, state folder, the raw declarations in `declared`, and the parsed servers and skipped entries in `table`. Personal and trusted project declarations can shadow a registration. Registrations from other plugins or copy extensions are excluded. The kit skips unresolved shell values by default. Pass `runCommand: piConfig.shellCommand` only if the full family resolves them. Apply the full adapter’s server policies to the supplied scopes. Read any author-declared lists from the owner’s copy folder and put durable data under its state folder.

Use the context and tool types from your adapter’s Pi SDK when annotating `PiBundleOptions<ExtensionContext, ToolDefinition>`. Return unprefixed Pi tool definitions and a `stop()` function. The kit prefixes and publishes the tools, hides retired definitions, and waits for `stop()` before serving a replacement group. Close the group’s connections, cancel pending work and unregister any hooks in `stop()`. Tool implementations, owner routing and confirmations for individual actions belong to the caller.

A value of `1` in `family.off` or any `offAliases` disables the family. A saved refusal excludes its owner even when `ask` is false. With `ask` enabled, an interactive session offers **Not now** and **Turn on**, once per owner. An unattended session leaves that owner off. Type `<key> preference <package>` to change the answer or `<key> preference` to see accepted names. The kit saves the answer at `<agentDir>/<names.choices>/<id>/choice`.

Copies stand down when the enabled full extension calls `announceFull<ExtensionContext>(pi, family)` before registering tools. A mid-session announcement cancels open questions and withdraws the family’s bundled tools. If the returned `session` exists, await `session.stopped` and start in `session.context` only while `session.shutdown` is live. Otherwise use the full extension’s normal startup. Copies also recognize older full releases by a visible tool from `family.full`. Pass those releases’ unprefixed names in `toolNames`.
