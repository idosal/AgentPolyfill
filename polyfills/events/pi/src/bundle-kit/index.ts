import { basename, dirname, join } from 'node:path';
import { realpathSync, statSync } from 'node:fs';
import type { ToolDefinition } from '@earendil-works/pi-coding-agent';
import { smallFile, type ChoiceOptions } from './choices.ts';
import type { BundleContext, PiHost } from './host.ts';
import { registerCopy } from './registry.ts';
import { ownerEntries, ownerTable, type PiConfig, type ServerTable } from './servers.ts';

export { defineFamily, familyOff, type Family } from '../../../core/src/bundle/family.ts';
export { announceFull, type FullArrival } from './family.ts';
export type { PiConfig, ServerTable } from './servers.ts';

export type OwnerScope = {
    name: string;
    id: string;
    root: string;
    copyFolder: string;
    stateFolder: string;
    declared: ReadonlyMap<string, Record<string, unknown>>;
    table: ServerTable;
};

type NamedTool = { name: string; execute(...args: never[]): Promise<unknown> };

export type PiBundleOptions<C extends BundleContext = BundleContext, Tool extends NamedTool = ToolDefinition> = ChoiceOptions & {
    piConfig: PiConfig;
    /** Resolve shell values only when the full adapter permits it. */
    runCommand?: (command: string) => string | undefined;
    /** Unprefixed names registered by releases of the full extension. */
    toolNames: readonly string[];
    /** Return unprefixed tool definitions and close this group's resources on stop. */
    serve(owners: readonly OwnerScope[], context: C, prefix: string): {
        tools: readonly Tool[];
        stop(): void | Promise<void>;
    };
};

/** The package root selects the default copy folder. A loaded entry path also supports relocation. */
export function registerPiBundle<C extends BundleContext, Tool extends NamedTool>(
    pi: PiHost<C> & { registerTool(tool: Tool): void }, location: string, options: PiBundleOptions<C, Tool>,
): void {
    let entry: string;
    let marker: { name: string; version: string };
    try {
        const path = realpathSync(location);
        entry = statSync(path).isDirectory() ? realpathSync(join(path, options.family.names.copy, 'bundled.js')) : path;
        if (basename(entry) !== 'bundled.js') return;
        const value = JSON.parse(smallFile(join(dirname(entry), 'version.json'), 16384) ?? 'null');
        if (!value || typeof value.version !== 'string') return;
        marker = value;
    } catch { return; }

    registerCopy<OwnerScope, object, C>(pi, entry, marker, {
        ...options,
        open(owner, rows) {
            const declared = ownerEntries(options.piConfig, owner.context, rows);
            const scope: OwnerScope = {
                name: owner.name, id: owner.key, root: owner.root, copyFolder: owner.folder,
                stateFolder: owner.base, declared, table: ownerTable(options.piConfig, owner.context, declared, options.runCommand),
            };
            return { tools: scope, async stop() {} };
        },
        publish(prefix, owners, context) {
            const service = options.serve([...owners.values()], context, prefix);
            let live = true;
            const definitions: Tool[] = [];
            function hide() {
                live = false;
                for (const tool of definitions) pi.registerTool({ ...tool, exposure: 'hidden' });
                return service.stop();
            }
            try {
                for (const tool of service.tools) {
                    const definition = {
                        ...tool, name: prefix + tool.name,
                        execute(...args: never[]) {
                            if (live) return tool.execute(...args);
                            return Promise.resolve({ content: [{ type: 'text', text: options.family.label + ' is unavailable for this plugin.' }], details: {}, isError: true });
                        },
                    };
                    pi.registerTool(definition);
                    definitions.push(definition);
                }
            } catch (error) {
                return Promise.resolve(hide()).then(() => { throw error; });
            }
            return hide;
        },
    });
}
