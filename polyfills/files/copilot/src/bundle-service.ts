import { createHash } from 'node:crypto';
import { LookupFailure, warn } from '../../../events/copilot/src/bundle-kit/diagnostics.ts';
import { isDeepStrictEqual } from 'node:util';
import type { BundleOptions, BundleSession, Dispatch, OwnerScope } from '../../../events/copilot/src/bundle-kit/index.ts';
import { pluginDeclaration, resolvePluginEntry } from '../../../events/copilot/src/bundle-kit/plugin-servers.ts';
import { parseServer } from '../../../events/copilot/src/bundle-kit/servers.ts';
import { secrets } from '../../../tasks/core/src/untrusted.ts';
import type { ServerTable } from '../../../tasks/core/src/upstream.ts';
import { FilesApp, mergeServerTables, type TargetMemory } from '../../core/src/app.ts';
import { DEFAULT_TOOL_NAMES } from '../../core/src/identity.ts';
import { keepSecret, settings } from '../../core/src/settings.ts';
import { files } from './files-family.ts';
import { askCopilot, sessionCwd, result, VERSION, type Session } from './main.ts';

export type FilesSession = BundleSession & Session;
type Invocation = { sessionId: string; signal?: AbortSignal };
type Json = Record<string, unknown>;
const failure = (text: string) => result({ text, isError: true });
const ownCheck = () => "Copilot's own approval of the server's tools (its prompt, --allow-tool and --deny-tool) doesn't apply to it.";
const emptyTable = (): ServerTable => ({ servers: Object.create(null), skipped: Object.create(null) });

function shortOwner(owner: string) {
    if (/^[a-z0-9][a-z0-9-]{0,38}$/.test(owner)) return owner;
    return 'p_' + createHash('sha256').update(owner).digest('hex').slice(0, 36);
}

function namesFor(leader: string) {
    const prefix = shortOwner(leader) + '_files_';
    return { list: prefix + DEFAULT_TOOL_NAMES.list, describe: prefix + DEFAULT_TOOL_NAMES.describe, call: prefix + DEFAULT_TOOL_NAMES.call };
}

/** What keeps the model from calling the server's own tool as well, at session start and in the tool descriptions. */
export function filesGuideline(leader: string, owners: string[]) {
    const names = namesFor(leader);
    return `To get the user a file from one of ${owners.join(', ')}'s MCP servers (an export, a download, a report or ` +
        `document to keep), call ${names.list} before any tool of that server. If it names the server, use ${names.call} and not ` +
        "the server's own tool: each call runs the tool, so calling both runs it twice.";
}

export function bundledTools(leader: string, owners: string[], dispatch: Dispatch) {
    // Copilot requires tool definitions before it returns the session or its server inventory.
    const definitions = new FilesApp({ identity: { toolNames: namesFor(leader) }, table: emptyTable(), downloads: '',
        host: 'Copilot', clientInfo: { name: shortOwner(leader) + '_files', version: VERSION }, ownCheck }).tools();
    const names = namesFor(leader);
    const steer = ' ' + filesGuideline(leader, owners);
    return definitions.map(tool => ({
        name: tool.name,
        description: 'Files for ' + owners.join(', ') + '. ' + tool.description + (tool.name === names.list || tool.name === names.call ? steer : ''),
        parameters: tool.inputSchema,
        handler: (args: Json, invocation?: Invocation) => dispatch(tool.name, { args: args ?? {}, invocation })
    }));
}

type Context = Parameters<BundleOptions<FilesSession>['serve']>[0];

export async function serveFiles({ session, leader, owners, home, onStop }: Context): Promise<Dispatch> {
    const env = process.env;
    const names = namesFor(leader);
    const only = env.MCP_FILES_SERVERS?.split(',').map(s => s.trim()).filter(Boolean);
    const skip = new Set(env.MCP_FILES_SKIP?.split(',').map(s => s.trim()));
    const childEnv = Object.fromEntries(Object.entries(env).filter((e): e is [string, string] => e[1] !== undefined));
    const read = async () => mergeServerTables(await Promise.all(owners.map(async owner => {
        const table = emptyTable();
        const used = new Set<string>();
        for (const [name, cfg] of Object.entries(await owner.declaredServers(table.skipped))) {
            // Keep expanded values out of results even when a variable is part of a URL path or local argument.
            try {
                const declaration = pluginDeclaration(name, owner.plugin);
                const found = declaration && resolvePluginEntry(declaration, owner.plugin, home, env);
                const { pluginIdentity, ...transport } = cfg;
                if (found && isDeepStrictEqual(transport, parseServer(files.label, found.entry, found.env, found.root, used))) {
                    table.servers[name] = cfg;
                    continue;
                }
            } catch (e) { if (e instanceof LookupFailure) table.skipped[name] = e.message; }
            table.skipped[name] ??= `Copilot could not confirm the current ${name} server entry, so open /mcp to check its configuration.`;
            warn(table.skipped[name]);
        }
        secrets.add(...used);
        return { owner: owner.owner, table };
    })));

    // Only a host reload admits a changed declaration. Compare the live owner as well as its transport.
    let loaded = read();
    const unlisten = session.on('session.mcp_server_status_changed', () => { loaded = read(); });
    const snapshot = async () => {
        const [current, baseline] = await Promise.all([read(), loaded]);
        const tables = new Map<string, ServerTable>();
        for (const [name, why] of Object.entries(current.table.skipped)) {
            const { owner } = current.sourceOf(name)!;
            const table = tables.get(owner) ?? emptyTable();
            tables.set(owner, table);
            table.skipped[name] = why;
        }
        for (const [name, cfg] of Object.entries(current.table.servers)) {
            const source = current.sourceOf(name)!;
            const table = tables.get(source.owner) ?? emptyTable();
            tables.set(source.owner, table);
            if ((only && !only.includes(source.name)) || skip.has(source.name)) {
                table.skipped[name] = 'excluded by MCP_FILES_SERVERS / MCP_FILES_SKIP';
            } else if (!isDeepStrictEqual(baseline.sourceOf(name), source) || !isDeepStrictEqual(baseline.table.servers[name], cfg)) {
                table.skipped[name] = 'its configuration changed after Copilot loaded it; reload the servers to use it';
            } else table.servers[name] = cfg;
        }
        return { tables, sourceOf: current.sourceOf };
    };

    const memory: TargetMemory = { targets: [] };
    const cache = new Map<string, { app: FilesApp; table: ServerTable }>();
    const apps = new Set<FilesApp>();
    const retire = (key: string, app: FilesApp) => {
        cache.delete(key);
        void app.finish().then(() => apps.delete(app));
    };
    const appFor = (owner: OwnerScope, table: ServerTable) => {
        const current = cache.get(owner.key);
        if (current && isDeepStrictEqual(current.table, table)) return current.app;
        if (current) retire(owner.key, current.app);
        const identity = { displayName: 'the Files copy in ' + owner.owner, logBaseName: shortOwner(owner.owner) + '_files',
            stateBase: owner.stateFolder, toolNames: names };
        const given = settings({ ...env, MCP_FILES_DIR: undefined }, identity);
        keepSecret(table, given.downloads);
        const app = new FilesApp({ ...given, table, host: 'Copilot', childEnv, memory, ownCheck,
            clientInfo: { name: identity.logBaseName, version: VERSION }, scrub: text => secrets.scrub(text) });
        cache.set(owner.key, { app, table });
        apps.add(app);
        return app;
    };
    onStop(async () => {
        unlisten();
        await Promise.all([...apps].map(app => app.stop()));
    });

    return async (tool, input) => {
        const { args, invocation } = input as { args: Json; invocation?: Invocation };
        if (invocation?.sessionId?.toLowerCase() !== session.sessionId.toLowerCase()) return failure('Files answers only the Copilot session it joined.');
        const signal = invocation.signal ?? new AbortController().signal;
        const { tables, sourceOf } = await snapshot();
        const source = typeof args.server === 'string' ? sourceOf(args.server) : undefined;
        const ask = askCopilot(session, signal);
        const check = async (owner: typeof owners[number]) => {
            const table = tables.get(owner.owner);
            if (!table || !await owner.allowed()) {
                const cached = cache.get(owner.key);
                if (cached) retire(owner.key, cached.app);
                return;
            }
            if ((tool !== names.list || args.server !== undefined) && source?.owner !== owner.owner) return;
            let approved = false;
            const answer = await appFor(owner, table).call(tool, args, { meta: {}, revision: '2025-11-25', signal, cwd: await sessionCwd(session),
                async ask(...params) {
                    const answer = await ask(...params);
                    if ('action' in answer && answer.action === 'accept' && typeof args.server === 'string') {
                        const fresh = await snapshot();
                        approved = isDeepStrictEqual(fresh.sourceOf(args.server), source)
                            && isDeepStrictEqual(fresh.tables.get(owner.owner)?.servers[args.server], table.servers[args.server])
                            && await owner.allowed();
                    }
                    return answer;
                },
                serverAllowed: () => approved
            });
            return { owner, answer };
        };
        const outputs: string[] = [];
        for (const row of await Promise.all(owners.map(check))) {
            if (!row) continue;
            if (tool !== names.list) return result(row.answer);
            outputs.push(row.owner.owner + '\n' + row.answer.text);
        }
        if (tool === names.list) return result({ text: outputs.join('\n\n') || 'No participating plugin declares a file server.' });
        return failure('No participating plugin declares that server. Use ' + names.list + ' for the current names.');
    };
}
