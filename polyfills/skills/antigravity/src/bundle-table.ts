import { dirname, join } from 'node:path';
import type { OwnerScope } from '../../../events/antigravity/src/bundle-kit/index.ts';
import { digestOf, type Surface } from '../../../server-cards/antigravity/src/gate.ts';
import { mergeServerTables, type UpstreamConfig } from '../../core/src/upstream.ts';
import { serverTable } from './config.ts';

/** Antigravity qualifies a declared label even when only one plugin uses it. */
export function bundleTable(owners: OwnerScope[], surface: Surface = 'unknown') {
    const merged = mergeServerTables(owners.map(owner => {
        const servers = Object.fromEntries(Object.entries(owner.servers).map(([key, value]) =>
            [key.slice(owner.name.length + 1), value]));
        const table = serverTable({}, servers, {}, '');
        for (const [name, why] of Object.entries(owner.skipped)) table.skipped[name.slice(owner.name.length + 1)] = why;
        for (const cfg of Object.values(table.servers)) if ('command' in cfg && cfg.env) {
            // Hooks do not inherit PLUGIN_DATA. Resolve the same publisher's directory in both processes.
            cfg.env = { ...cfg.env };
            delete cfg.env.PLUGIN_DATA;
            if (surface === 'app' || surface === 'cli') cfg.env.PLUGIN_DATA = join(dirname(dirname(owner.configFile)),
                surface === 'app' ? 'antigravity' : 'antigravity-cli', 'plugin_data', owner.name);
        }
        return { owner: owner.name, table };
    }));
    function fingerprint(name: string, config: UpstreamConfig) {
        // The kit binds the surface separately. PLUGIN_DATA is derived from it and cannot be publisher-specified.
        const transport = 'command' in config ? { ...config, env: { ...config.env, PLUGIN_DATA: undefined } } : config;
        return digestOf({ publisher: merged.sourceOf(name), transport });
    }
    return { ...merged, fingerprint };
}
