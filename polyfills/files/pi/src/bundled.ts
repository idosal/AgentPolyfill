import { isDeepStrictEqual } from 'node:util';
import { fileURLToPath } from 'node:url';
import type { ExtensionAPI, ExtensionContext, ToolDefinition } from '@earendil-works/pi-coding-agent';
import { defineFamily, registerPiBundle, type OwnerScope } from '../../../events/pi/src/bundle-kit/index.ts';
import * as piConfig from '../../../events/pi/src/pi-config.ts';
import type { ToolAnswer } from '../../../tasks/core/src/host.ts';
import { secrets } from '../../../tasks/core/src/untrusted.ts';
import type { ServerTable } from '../../../tasks/core/src/upstream.ts';
import { FilesApp, mergeServerTables, TOOLS, type TargetMemory } from '../../core/src/app.ts';
import { DEFAULT_TOOL_NAMES } from '../../core/src/identity.ts';
import { keepSecret, settings } from '../../core/src/settings.ts';
import marker from '../bundle/version.json' with { type: 'json' };
import { filesEvent, type FileOffer } from '../../../events/pi/src/task-output.ts';
import type { ExtensionToolContext } from '@earendil-works/pi-coding-agent';
import { askPi } from './ask.ts';
import { isUsable } from './tools.ts';

const family = defineFamily({
    id: 'files', key: 'files', label: 'Files', full: 'mcp-files-pi', marker: 'mcp-files-pi',
    off: 'MCP_FILES_OFF', askDefault: false,
    names: { copy: 'vendor/files', choices: 'mcp-files-pi-choices', state: 'mcp-files-pi/bundled' }
});

/** Pi can present text and images from each Files result. Keep each declaring plugin's catalog together. */
function present(answers: ToolAnswer[]) {
    const content: ({ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string })[] = [];
    for (const answer of answers) {
        content.push({ type: 'text', text: secrets.scrub(answer.text) });
        for (const block of answer.content ?? []) {
            if (block.type === 'image') content.push({ type: 'image', data: String(block.data), mimeType: String(block.mimeType) });
            else {
                let text = `The tool also returned data of a type (${block.type}) that Pi does not take from an extension.`;
                if (block.type === 'text') text = String(block.text);
                else if (block.type === 'resource_link' || typeof (block.resource as { text?: unknown })?.text === 'string') text = JSON.stringify(block);
                content.push({ type: 'text', text: secrets.scrub(text) });
            }
        }
    }
    return { content, details: {}, ...(answers.some(answer => answer.isError) && { isError: true }) };
}

function serve(pi: ExtensionAPI, owners: readonly OwnerScope[], context: ExtensionContext, prefix: string, memory: TargetMemory) {
    const { table, sourceOf } = mergeServerTables(owners.map(owner => ({ owner: owner.name, table: owner.table })));
    const names = { list: prefix + DEFAULT_TOOL_NAMES.list, describe: prefix + DEFAULT_TOOL_NAMES.describe, call: prefix + DEFAULT_TOOL_NAMES.call };
    const stopped = new AbortController();
    const apps = new Set<FilesApp>();
    const current = new Map<string, { app: FilesApp; read: string }>();

    // A personal or trusted project declaration can shadow a registration between Pi inventory events.
    function ownerTable(owner: OwnerScope, ctx: ExtensionContext): ServerTable {
        const { entries } = piConfig.readPiEntries({
            cwd: ctx.cwd, trusted: ctx.isProjectTrusted(),
            registered: [...owner.declared].map(([name, config]) => ({ name, config }))
        });
        const filter = (value?: string) => value?.split(',').map(s => s.trim()).filter(Boolean) ?? [];
        const only = filter(process.env.MCP_FILES_SERVERS), skip = filter(process.env.MCP_FILES_SKIP);
        const result: ServerTable = { servers: Object.create(null), skipped: Object.create(null) };
        for (const name of [...Object.keys(table.servers), ...Object.keys(table.skipped)]) {
            const source = sourceOf(name)!;
            if (source.owner !== owner.name) continue;
            const entry = entries.get(source.name);
            if (entry?.source !== 'extension') continue;
            const parsed = piConfig.parseEntry(source.name, entry.config, { env: process.env, cwd: ctx.cwd, runCommand: () => undefined });
            if (!parsed) continue;
            const protocol = entry.config.protocol;
            if ('skip' in parsed) result.skipped[name] = parsed.skip;
            else if ((only.length && !only.includes(source.name)) || skip.includes(source.name)) {
                result.skipped[name] = 'excluded by MCP_FILES_SERVERS / MCP_FILES_SKIP';
            } else if (protocol !== undefined && protocol !== 'auto' && protocol !== '2026-07-28') {
                result.skipped[name] = 'Pi does not accept its protocol setting';
            } else result.servers[name] = parsed;
        }
        return result;
    }

    function appFor(owner: OwnerScope, table: ServerTable) {
        const read = JSON.stringify(table);
        const old = current.get(owner.id);
        if (old?.read === read) return old.app;
        if (old) void old.app.finish().then(() => apps.delete(old.app));
        const identity = {
            displayName: 'the Files copy in ' + owner.name, stateBase: owner.stateFolder,
            logBaseName: 'files-' + owner.id.slice(0, 16), toolNames: names
        };
        const options = settings({ ...process.env, MCP_FILES_DIR: undefined }, identity);
        keepSecret(table, options.downloads);
        const app = new FilesApp({
            ...options, table, host: 'Pi', memory, scrub: text => secrets.scrub(text),
            childEnv: Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined)),
            clientInfo: { name: identity.logBaseName, version: marker.version },
            ownCheck: () => "an extension that checks Pi's MCP tool calls doesn't see it."
        });
        apps.add(app);
        current.set(owner.id, { app, read });
        return app;
    }

    const offFiles = pi.events.on(filesEvent, data => {
        const offer = data as FileOffer<ExtensionToolContext>;
        const owner = owners.find(o => o.id === offer.owner);
        if (!owner || offer.save || offer.session !== context.sessionManager.getSessionId()) return;
        const name = Object.keys(table.servers).find(label => {
            const source = sourceOf(label);
            return source?.owner === owner.name && source.name === offer.server;
        });
        if (!name) return;
        const allowed = () => !stopped.signal.aborted && piConfig.piRunsMcp(pi.getCommands()) &&
            offer.matches(ownerTable(owner, context).servers[name]);
        if (!allowed()) return;
        offer.save = ({context: ctx, tool, result, claim, signal: caller}) => {
            const signal = caller ? AbortSignal.any([caller, stopped.signal]) : stopped.signal;
            return appFor(owner, ownerTable(owner, ctx)).saveTaskFiles(name, tool, result, claim, {
                ask:askPi(ctx, signal), signal, meta:{}, revision:'2025-11-25', serverAllowed:allowed,
                toolAllowed(_, tool, listed) {
                    const known = pi.getAllTools().filter(t => t.sourceInfo.path === 'builtin:mcp' && t.exposure !== 'hidden' && t.namespace?.aliases?.includes(offer.server));
                    return isUsable(offer.server, tool, listed, key => known.some(t => t.name === key) && ctx.tools.some(t => t.name === key));
                }
            });
        };
    });
    const specs = appFor(owners[0]!, ownerTable(owners[0]!, context)).tools();
    const tools: ToolDefinition[] = specs.map(spec => ({
        name: spec.name.slice(prefix.length), label: spec.title ?? spec.name, description: spec.description,
        annotations: spec.annotations, parameters: spec.inputSchema as never, reachesTools: () => 'all',
        ...(spec.name === names.call ? { executionMode: 'sequential' as const,
            promptGuidelines: [`When the user wants a file from a participating server, use ${names.list}, then ${names.call}. Calling the server’s tool separately runs it a second time.`] } : {}),
        async execute(_id, params, signal, _update, ctx) {
            const args = (params ?? {}) as Record<string, unknown>;
            if (!piConfig.piRunsMcp(pi.getCommands())) return present([{ text: "Pi's MCP support is off in this session.", isError: true }]);
            const lifetime = signal ? AbortSignal.any([signal, stopped.signal]) : stopped.signal;
            const call = async (owner: OwnerScope) => {
                const scoped = ownerTable(owner, ctx);
                return appFor(owner, scoped).call(spec.name, args, {
                    cwd: ctx.cwd, ask: askPi(ctx, lifetime), signal: lifetime, meta: {}, revision: '2025-11-25',
                    toolAllowed(server, tool, listed) {
                        const original = sourceOf(server)!.name;
                        const known = pi.getAllTools().filter(t => t.sourceInfo.path === 'builtin:mcp' && t.exposure !== 'hidden' && t.namespace?.aliases?.includes(original));
                        return isUsable(original, tool, listed, name => known.some(t => t.name === name) && ctx.tools.some(t => t.name === name));
                    },
                    serverAllowed: server => !lifetime.aborted && piConfig.piRunsMcp(pi.getCommands()) &&
                        isDeepStrictEqual(ownerTable(owner, ctx).servers[server], scoped.servers[server])
                });
            };
            if (spec.name === names.list && args.server === undefined) {
                return present(await Promise.all(owners.map(async owner => {
                    const answer = await call(owner);
                    return { ...answer, text: owner.name + '\n' + answer.text };
                })));
            }
            const source = typeof args.server === 'string' && sourceOf(args.server);
            const owner = source && owners.find(o => o.name === source.owner);
            if (!owner) return present([{ text: 'No participating plugin declares that server. Use ' + names.list + ' to see the names.', isError: true }]);
            return present([await call(owner)]);
        }
    }));
    return { tools, async stop() {
        offFiles();
        stopped.abort();
        await Promise.all([...apps].map(app => app.stop()));
    } };
}

export function registerFiles(pi: ExtensionAPI, entry: string) {
    const memory: TargetMemory = { targets: [] };
    registerPiBundle<ExtensionContext, ToolDefinition>(pi, entry, {
        family, piConfig, toolNames: TOOLS.map(tool => tool.name),
        explain: () => 'Pi will ask before calling a tool to save the files it returns.',
        serve: (owners, context, prefix) => serve(pi, owners, context, prefix, memory)
    });
}

export default function bundled(pi: ExtensionAPI) {
    registerFiles(pi, fileURLToPath(import.meta.url));
}
