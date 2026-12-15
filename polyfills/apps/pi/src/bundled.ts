import { getPackageDir, VERSION } from '@earendil-works/pi-coding-agent';
import type { ExtensionAPI, ExtensionContext, ToolDefinition } from '@earendil-works/pi-coding-agent';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { announceFull, familyOff, registerPiBundle, type OwnerScope, type PiConfig } from '../../../events/pi/src/bundle-kit/index.ts';
import { packageOf } from '../../../events/pi/src/bundle-kit/package.ts';
import * as piConfig from '../../../events/pi/src/pi-config.ts';
import { createViewer } from '../index.ts';
import type { createRouter } from '../routing.mjs';
import { protectBundleCatalog } from '../visibility.mjs';
import { appsFamily } from './family.ts';

type Router = ReturnType<typeof createRouter>;
type Entry = {name:string; scope:string; source:string; config:Record<string, unknown>};

type Sources = WeakMap<object, string>;

// The kit supplies only this owner's registrations to its config reader. Keep
// the exact declaring file with the raw config it returns, across the election.
function ownerConfig(sources: Sources): PiConfig {
    return {...piConfig, readPiEntries(options) {
        const result = piConfig.readPiEntries(options);
        for (const row of options.registered) {
            const entry = result.entries.get(row.name);
            if (entry?.source !== 'extension') continue;
            const config = structuredClone(entry.config);
            sources.set(config, row.extensionPath);
            result.entries.set(row.name, {...entry, config});
        }
        return result;
    }};
}

function serve(pi: ExtensionAPI, scopes: readonly OwnerScope[], ctx: ExtensionContext, prefix: string,
    router: Router, helper: string, sources: Sources) {
    const entries = new Map<string, {source:string; config:Record<string, unknown>; owner:string}>();
    for (const scope of scopes) {
        for (const [name, config] of scope.declared) {
            const source = sources.get(config);
            if (source && config.enabled !== false) entries.set(name, {source, config, owner:scope.id});
        }
    }
    function snapshot(name: string) {
        const record = entries.get(name);
        if (!record) return;
        try {
            if (pi.getMcpServers().some(row => row.name === name && row.extensionPath === record.source &&
                isDeepStrictEqual(row.config, record.config))) return record;
        } catch { /* Pi has retired the extension that owns this group. */ }
    }
    const group = router.add(({entry}: {entry:Entry}) => {
        const record = entry.scope === 'extension' && snapshot(entry.name);
        return record && record.source === entry.source && isDeepStrictEqual(record.config, entry.config);
    });
    group.bridge.openTool = prefix + 'open_mcp_app';
    const viewer = createViewer(pi, group.bridge, snapshot, prefix, helper);
    viewer.start(ctx);
    const off = pi.on('input', async (event, ctx) => {
        const [name, id, extra] = event.text.trim().split(/\s+/);
        if (ctx.mode === 'tui' && event.source !== 'extension' && name === prefix + viewer.tool.name && !extra && (!id || /^(last|[a-f0-9]{8})$/.test(id))) {
            await viewer.open(ctx, undefined, undefined, id);
            return {action:'handled'};
        }
    });
    const tool = {...viewer.tool, reachesTools: () => [...entries.keys()].filter(snapshot)
        .map(name => 'mcp__' + name.replaceAll('-', '_'))};
    return {tools:ctx.mode === 'tui' ? [tool] : [], stop() { group.stop(); off(); return viewer.dispose(); }};
}

export function registerAppsCopy(pi: ExtensionAPI, entry: string, load: () => Router | undefined = () => protectBundleCatalog(getPackageDir(), VERSION)) {
    let router: Router | undefined;
    if (!familyOff(appsFamily, process.env)) {
        try { router = load(); }
        catch (error) {
            // Pi loads every copy on the same bus. Only the first reports the unrecognized build.
            const channel = 'agentpolyfill.apps.pi.disabled.v1';
            const previous = {reported:false};
            pi.events.emit(channel, previous);
            if (!previous.reported) {
                pi.events.on(channel, data => { (data as typeof previous).reported = true; });
                const reason = error instanceof Error ? error.message : 'Unknown Pi build.';
                pi.on('session_start', (_event, ctx) => ctx.ui.notify('MCP Apps disabled. ' + reason, 'warning'));
            }
            return;
        }
        if (!router) return; // A released full extension already owns the runtime.
        pi.on('session_start', () => {
            const setup = { pending: false };
            pi.events.emit('agentpolyfill.apps.pi.setup.v1', setup);
            if (setup.pending) return;
            // An older full registers its command during loading and its tool later in startup.
            if (pi.getCommands().some(cmd => cmd.name === 'mcp-app' && packageOf(cmd.sourceInfo.path)?.name === appsFamily.full)) {
                announceFull<ExtensionContext>(pi, appsFamily);
            }
        });
    }
    const sources: Sources = new WeakMap();
    registerPiBundle<ExtensionContext, ToolDefinition>(pi, entry, {
        family:appsFamily, piConfig:ownerConfig(sources), toolNames:['open_mcp_app'],
        serve: (owners, ctx, prefix) => serve(pi, owners, ctx, prefix, router!, join(dirname(entry), 'renderer', 'helper.mjs'), sources),
    });
}

export default function bundled(pi: ExtensionAPI) {
    registerAppsCopy(pi, fileURLToPath(import.meta.url));
}
