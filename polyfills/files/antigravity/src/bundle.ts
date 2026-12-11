import { AsyncLocalStorage } from 'node:async_hooks';
import { dirname, join, resolve } from 'node:path';
import { createBundleKit, defineFamily, type Call, type Handler, type Host, type OwnerScope, type Service } from '../../../events/antigravity/src/bundle-kit/index.ts';
import { bundleHost } from '../../../events/antigravity/src/bundle-host.ts';
import { TICKET_ARG } from '../../../server-cards/antigravity/src/gate.ts';
import type { CallContext } from '../../../tasks/core/src/host.ts';
import { secrets } from '../../../tasks/core/src/untrusted.ts';
import { isHttp } from '../../../tasks/core/src/upstream.ts';
import { declaresDownloads, declaresNativeFiles, FilesApp, instructionsFor, mergeServerTables, TOOLS, type TargetMemory } from '../../core/src/app.ts';
import { keepSecret, openLog, settings } from '../../core/src/settings.ts';
import { serve } from '../../codex/src/mcp-server.ts';
import { CALL, callDigest, filesHook, FILE_BINDING, fileBinding, review, workspace } from './approval.ts';
import { serverTable } from './server-table.ts';
import version from '../version.json' with { type: 'json' };

type Json = Record<string, unknown>;
export const family = defineFamily({
    id: 'files', key: 'files', label: 'Files', full: 'mcp-files', off: 'MCP_FILES_OFF',
    marker: 'mcp-files-antigravity', askDefault: false,
    names: { bundles: 'mcp-files/bundles', settings: 'mcp-files/settings.json', copy: 'lib/files', version: 'version.json' }
});
export const flag = '--agentpolyfill-files-bundle';

function member(scope: OwnerScope, surface?: Call['surface']) {
    // Antigravity filters use its qualified server names. Present plugin declaration names after filtering.
    const qualified = serverTable(scope.configFile, scope.settings, {}, scope.servers);
    const unprefix = <T>(entries: Record<string, T>) => Object.fromEntries(Object.entries(entries)
        .map(([key, value]) => [key.slice(scope.name.length + 1), value]));
    for (const cfg of Object.values(qualified.servers)) {
        // The ticket records the hook's surface. Only this trusted surface selects the declaring owner's data path.
        if (!isHttp(cfg) && cfg.env) {
            cfg.env = { ...cfg.env };
            delete cfg.env.PLUGIN_DATA;
            if (surface === 'app' || surface === 'cli') {
                const product = surface === 'app' ? 'antigravity' : 'antigravity-cli';
                cfg.env.PLUGIN_DATA = join(dirname(dirname(scope.configFile)), product, 'plugin_data', scope.name);
            }
        }
    }
    return { owner: scope.name, table: { servers: unprefix(qualified.servers), skipped: unprefix({ ...qualified.skipped, ...scope.skipped }) } };
}

function selection(owners: OwnerScope[], args: Json, surface?: Call['surface']) {
    const { table, sourceOf } = mergeServerTables(owners.map(scope => member(scope, surface)));
    const source = typeof args.server === 'string' ? sourceOf(args.server) : undefined;
    const owner = owners.find(o => o.name === source?.owner) ?? owners[0];
    if (!owner) return;
    const identity = { displayName: 'Files in ' + owner.name, logBaseName: owner.name + '-files', stateBase: owner.stateFolder };
    const dir = owner.settings.MCP_FILES_DIR?.trim();
    const env = dir ? { ...owner.settings, MCP_FILES_DIR: resolve(owner.stateFolder, dir) } : owner.settings;
    const options = settings(env, identity, () => {});
    keepSecret(table, options.downloads);
    return { table, identity, options };
}

function approval(args: Json, selected: ReturnType<typeof selection>, binding?: string) {
    return bundleHost.callDigest(CALL, selected ? {
        owner: selected.identity.stateBase, call: callDigest(args, selected.table, selected.options, binding)
    } : { unavailable: true });
}

export function filesBundle() {
    const requests = new AsyncLocalStorage<CallContext>();
    const memory: TargetMemory = { targets: [] };
    const apps = new Set<FilesApp>();
    let nativeDownloads = false;
    let native = false;
    const host: Host = {
        ...bundleHost,
        answerHook: filesHook,
        serve(options) {
            if (options.endAfterList) return bundleHost.serve(options);
            // Files replies include the tool's schema and result blocks. Its transport also observes native downloads and cancellations.
            const closed = serve({
                ...options, instructions: () => native ? 'Antigravity takes file downloads itself.' : options.instructions,
                tools: () => native ? [] : options.tools(),
                call: (name, args, ctx) => native ? Promise.resolve({ text: 'Antigravity takes file downloads itself.', isError: true }) :
                    requests.run(ctx, () => options.call(name, args)),
                onDeclared(caps, where) {
                    nativeDownloads ||= declaresDownloads(caps);
                    if (declaresNativeFiles(caps)) {
                        native = true;
                        for (const app of apps) app.declared(caps, where);
                    }
                },
                input: process.stdin, output: process.stdout, scrub: s => secrets.scrub(s), log: () => {}
            });
            void closed.then(options.onClose);
            return { close() { for (const app of apps) void app.stop(); } };
        }
    };
    const kit = createBundleKit({
        family, serverKey: 'fi', flag, pluginServers: true, pluginsSwitch: 'MCP_FILES_PLUGINS',
        settingsKeys: ['MCP_FILES_DIR', 'MCP_FILES_MAX_MB', 'MCP_FILES_ORIGINS', 'MCP_FILES_SERVERS', 'MCP_FILES_SKIP', 'MCP_FILES_CONNECT_TIMEOUT_MS'],
        tools: TOOLS.map(tool => ({ ...tool, inputSchema: { ...tool.inputSchema, properties: { ...tool.inputSchema.properties as Json,
            [FILE_BINDING]: { type: "string", description: "Set by the approval hook." }, [TICKET_ARG]: { type: 'string', description: "Set by the plugin's approval hook. Leave it out." } } } })),
        questionDetail: owner => 'Antigravity will ask before transferring files with ' + owner + '.',
        appDetail: owner => 'Antigravity will ask before transferring files with ' + owner + '.'
    }, host);

    const approvedFiles = new WeakMap<Json, string>();
    const service: Service = {
        version: version.version,
        instructions: instructionsFor('Antigravity', { displayName: 'Bundled Files' }) + ' Use the eager tools by name. Antigravity asks before each transfer.',
        ticketDigest(name, args, owners) {
            if (name !== CALL) return host.callDigest(name, args);
            const binding = fileBinding(args);
            approvedFiles.set(args, binding);
            return approval(args, selection(owners, args), binding);
        },
        handlers(_publisher, owners) {
            const rules: Record<string, Handler> = {};
            for (const { name } of TOOLS) rules[name] = async (args, input) => {
                const meta = { surface: host.surfaceOf(input.transcriptPath) };
                if (name !== CALL) return { pass: "Antigravity's usual approval applies.", digest: host.callDigest(name, args), meta };
                const selected = selection(owners, args, meta.surface);
                if (!selected) return { deny: 'No permitted plugin serves this selection.' };
                const verdict = await review(args, selected.table, selected.options, memory, selected.identity.displayName, workspace(input));
                // PLUGIN_DATA comes from the recorded surface. The kit verifies the ticket
                // against the publisher declaration before exposing that surface to the server.
                return 'deny' in verdict ? verdict : { ...verdict, meta, digest: approval(verdict.args, selection(owners, verdict.args), verdict.binding) };
            };
            return rules;
        },
        async serveOwners(owners, call) {
            const selected = selection(owners, call.args, call.surface);
            const ctx = requests.getStore();
            if (native || !ctx || !selected) return { text: 'Files is unavailable.', isError: true };
            const { table, options, identity } = selected;
            const app = new FilesApp({ ...options, table, host: 'Antigravity', memory,
                clientInfo: { name: identity.logBaseName, version: version.version },
                log: openLog(identity.stateBase, identity.logBaseName), scrub: s => secrets.scrub(s),
                ownCheck: server => `Antigravity's own approval of ${server}'s tools doesn't apply to it: this question takes its place.`
            });
            apps.add(app);
            try {
                const approved = approvedFiles.get(call.args);
                const digest = call.name === CALL && approved !== undefined ? approval(call.args, selected, approved) : undefined;
                let binding = '';
                return await app.call(call.name, call.args, { ...ctx, nativeDownloads, prepared: plan => { binding = plan.binding; }, ask: async () => {
                    // The kit redeemed the card. Configuration and consent must still match immediately before transfer.
                    if (call.name !== CALL || native || !digest || approved !== binding || !call.conversationEnabled(call.conversationId) ||
                        digest !== approval(call.args, selection(call.currentScopes(), call.args, call.surface), binding)) {
                        return { unavailable: 'The approved configuration or plugin choice has changed.' };
                    }
                    return { action: 'accept', content: { decision: 'call' } };
                } });
            } finally {
                await app.finish();
                apps.delete(app);
            }
        }
    };
    return { kit, service };
}
