# A bundled copy on Antigravity

Bundle `server.mjs` from `polyfills/<family>/antigravity/src/`. Pass the family's tool definitions and the shared Antigravity bindings for stdio, hooks, configuration and locks.

```ts
import { fileURLToPath } from 'node:url';
import { createBundleKit, defineFamily } from '../../../events/antigravity/src/bundle-kit/index.ts';
import { bundleHost } from '../../../events/antigravity/src/bundle-host.ts';

const family = defineFamily({
    id: 'files', key: 'files', label: 'Files', full: 'mcp-files', off: 'MCP_FILES_OFF',
    marker: 'mcp-files-antigravity', askDefault: false,
    names: { bundles: 'mcp-files/bundles', settings: 'mcp-files/settings.json',
        copy: 'lib/files', version: 'version.json' }
});
const kit = createBundleKit({
    family, serverKey: 'fi', flag: '--agentpolyfill-files-bundle', tools
}, bundleHost);
await kit.run(fileURLToPath(import.meta.url), process.argv.slice(2), {
    version, instructions, handlers, serveOwners
});
```

**Register the copy.** In `mcp_config.json`, set the two-letter server key to command `node` with args `["${PLUGIN_ROOT}/{folder}/server.mjs", "--agentpolyfill-<id>-bundle"]`. The default folder is `names.copy`. The registered path locates a moved copy. Write the marker name and semantic version to `names.version` beside the entry, for example `{"name":"mcp-files-antigravity","version":"1.0.0"}`. Use the manifest’s ask default. If sharing an entry with the full plugin, dispatch to `kit.run` for the copy flag or `kit.isChoice(entry, argv)`.

**Wire the hooks.** Mark the tools and the kit's reserved `enable` tool eager. Under `kit.hookGroup(owner)` in `hooks.json`, match their complete `mcp_<owner>_<serverKey>_<tool>` names (64 characters maximum). Run the entry with the copy flag and `--hook gate` for PreToolUse, `--hook start` for SessionStart, `--hook pre-invocation` for PreInvocation and `--hook stop` for Stop.

**Serve the owners.** Supply the family's existing approval handlers. Return a deny, pass or ask verdict. Bind a ticket with `bundleHost.callDigest(name, args)` and `meta.surface = bundleHost.surfaceOf(input.transcriptPath)`. For approvals covering endpoints or settings, supply the matching `ticketDigest(name, args, owners)`. Antigravity can supply `PLUGIN_DATA` to the server alone. Resolve any approval-dependent path for the same owner in both processes.

The kit calls `serveOwners(owners, call)` after ticket redemption and conversation claims. Each scope supplies the installed plugin name and ID (both the plugin name here), root, actual copy folder, private state folder, settings and portable servers keyed by `<owner>_<key>`. Personal declarations reserve names and transports. Copy launchers are excluded. Use the supplied scopes for upstreams and policies. The caller owns connections, tool results and background work.

**Election.** The family's enabled full installation takes over. Hooks detect workspace installations per conversation. The newest permitted combinable copy serves the group, breaking ties by ascending plugin name. A plugin with `"combine": false` serves itself. Missing shared claims fall back to owner-only service under a local lock.

**Choices.** Missing `bundle.json` uses `askDefault` and combines. A copy requiring consent stays off in unattended sessions and the IDE. The interactive CLI offers an approval card once. The App's session-start hook supplies a one-time notice with the command. Live App display is unconfirmed. Use `questionDetail(owner)` and `appDetail(owner)` for family-specific explanations.

Run `node "<installed copy>/server.mjs" --choice off`, `on` or `reset`, then reopen the conversation. The command works before the question. A saved off excludes that owner from shared service too. Reset restores the publisher's default. Choices and claims live under `~/.gemini/agentpolyfill/<names.bundles>/`.

Set `family.off` or an `offAliases` name to the string `"1"` in the environment or `~/.gemini/agentpolyfill/<names.settings>`. When set, `AGENTPOLYFILL_STATE_DIR` also supplies settings from that relative path. Pass additional family keys in `settingsKeys` and the optional plugin-discovery switch in `pluginsSwitch`.
