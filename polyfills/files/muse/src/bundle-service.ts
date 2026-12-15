import type { Member, OwnerScope, Registration } from '../../../events/muse/src/bundle-host.ts';
import { secrets } from '../../../tasks/core/src/untrusted.ts';
import { declaresDownloads, declaresNativeFiles, FilesApp, instructionsFor, mergeServerTables, TOOLS, type TargetMemory } from '../../core/src/app.ts';
import { DEFAULT_TOOL_NAMES } from '../../core/src/identity.ts';
import { keepSecret, openLog, settings } from '../../core/src/settings.ts';
import { serve } from '../../codex/src/mcp-server.ts';
import { displayRequest, askTyped, CONFIRM_TTL_MS, confirmFromPrompt, consume, purge, registerServer, sweep, unregisterServer } from './confirm.ts';
import { withSettings } from './muse.ts';

const unavailable = () => ({ isError: true, text: 'Files cannot use that tool or server in this session.' });

export function fileService(scopes: OwnerScope[], session: string, version: string, inventory: () => Member[]) {
    const owners = new Map(scopes.map(scope => [scope.owner, scope]));
    const serving = process.env.MUSE_PLUGIN_ID!;
    const displayName = 'Files for ' + serving;
    const memory: TargetMemory = { targets: [] };
    const apps = new Set<FilesApp>();
    const current = new Map<string, { binding: string; app: FilesApp }>();
    const instances = new Map(scopes.map(s => [s.owner, {
        base: s.state, id: registerServer(s.state), log: openLog(s.state, s.owner + '-files')
    }]));
    const sweepTimer = setInterval(() => {
        for (const { base, log } of instances.values()) {
            try { sweep(base); } catch { log('could not sweep expired file questions'); }
        }
    }, CONFIRM_TTL_MS).unref();
    let nativeDownloads = false;
    let native = false;

    // The startup claims cap this session's scope. Muse can withdraw approvals or change definitions during a call.
    function snapshot() {
        const rows = inventory().filter(m => owners.get(m.owner)?.root === m.root);
        const members = rows.flatMap(m => {
            const env = withSettings(process.env, m.base);
            if (env.MCP_FILES_OFF === '1') return [];
            const prefix = 'plugin:' + m.owner + ':';
            const servers = Object.fromEntries(Object.entries(m.table.servers)
                .filter(([name]) => name.startsWith(prefix)).map(([name, cfg]) => [name.slice(prefix.length), cfg]));
            return [{ owner: m.owner, base: m.base, env, table: { servers, skipped: {} }, skipped: m.table.skipped }];
        });
        const { table, sourceOf } = mergeServerTables(members);
        const routes = members.map(({ owner, base, env, skipped }) => {
            const servers = Object.fromEntries(Object.entries(table.servers).filter(([name]) => sourceOf(name)?.owner === owner));
            const policy = [env.MCP_FILES_SKIP, env.MCP_FILES_DIR, env.MCP_FILES_MAX_MB, env.MCP_FILES_ORIGINS, env.MCP_FILES_CONNECT_TIMEOUT_MS];
            const binding = JSON.stringify([serving, owner, servers, policy]);
            return { owner, base, env, binding, table: { servers, skipped: {} }, skipped };
        });
        return { routes, sourceOf };
    }
    type Route = ReturnType<typeof snapshot>['routes'][number];

    function refresh() {
        const view = snapshot();
        for (const [owner, previous] of current) {
            const next = view.routes.find(r => r.owner === owner);
            if (next?.binding === previous.binding) continue;
            if (next) confirmFromPrompt(next.base, session, '', false);
            else purge(owners.get(owner)!.state);
            current.delete(owner);
            void previous.app.finish().then(() => apps.delete(previous.app));
        }
        return view;
    }

    function appFor(route: Route) {
        const cached = current.get(route.owner);
        if (cached) return cached.app;
        const options = settings(route.env, {
            stateBase: route.base, displayName: 'Files for ' + route.owner, logBaseName: route.owner + '-files'
        }, instances.get(route.owner)!.log);
        keepSecret(route.table, options.downloads);
        const app = new FilesApp({
            ...options, table: route.table, host: 'Muse', clientInfo: { name: route.owner + '-files', version },
            ownCheck: server => `Muse's approval of ${server}'s tools does not apply to this connection. This question takes its place.`,
            scrub: text => secrets.scrub(text), memory
        });
        current.set(route.owner, { binding: route.binding, app });
        apps.add(app);
        return app;
    }

    function listen(registration: Registration) {
        const closed = serve({
            ...registration,
            instructions: () => native ? displayName + ' stands down because Muse handles file downloads.' : instructionsFor('Muse', { displayName }) +
                ' Muse displays the question and phrase. End your turn. Repeat the same call only after the user types the phrase.',
            tools: () => !native && refresh().routes.length ? TOOLS : [],
            onDeclared: (caps, where) => {
                nativeDownloads ||= declaresDownloads(caps);
                if (!declaresNativeFiles(caps)) return;
                native = true;
                for (const app of apps) app.declared(caps, where);
            },
            async call(name, args, ctx) {
                if (native || !registration.tools.includes(name)) return unavailable();
                const view = refresh();
                if (!view.routes.length) return unavailable();
                if (name === DEFAULT_TOOL_NAMES.list && args.server === undefined) {
                    const lists = await Promise.all(view.routes.map(async route => {
                        const result = await appFor(route).call(name, args, {...ctx, nativeDownloads});
                        return [route.owner, result.text, ...Object.values(route.skipped)].join('\n');
                    }));
                    return { text: lists.join('\n\n') };
                }
                const source = typeof args.server === 'string' && view.sourceOf(args.server);
                const route = source && view.routes.find(r => r.owner === source.owner);
                if (!route || !source) return unavailable();
                const app = appFor(route);
                const qualified = 'plugin:' + route.owner + ':' + source.name;
                // A typed approval belongs to this invocation. The file client checks policy
                // repeatedly before dispatch, but only the approval step may spend the permit.
                let approved = false;
                const policy = () => {
                    const latest = snapshot().routes.find(r => r.owner === route.owner);
                    if (!latest) return 'off';
                    return latest.binding === route.binding ? 'current' : 'changed';
                };
                let fileBinding = '';
                return app.call(name, args, {
                    ...ctx, nativeDownloads, cwd: process.cwd(), prepared: plan => { fileBinding = plan.binding; },
                    ask: async message => {
                        if (app.holdsSecret(message)) return { unavailable: 'the question holds a value that cannot be shown' };
                        const result = askTyped(route.base, session, qualified, String(args.tool), message, route.binding + fileBinding, { sending: !!fileBinding });
                        if ('unavailable' in result) return result;
                        if ('pending' in result) return {
                            waiting: displayRequest(message, result.reference)
                        };
                        approved = session !== undefined && consume(route.base, session, result.ready, policy);
                        if (!approved) return { unavailable: 'the typed approval is no longer valid' };
                        return { action: 'accept', content: { decision: 'call' } };
                    },
                    serverAllowed: () => approved && policy() === 'current'
                });
            },
            input: process.stdin, output: process.stdout, scrub: text => secrets.scrub(text),
            log: message => instances.get(serving)?.log(message)
        });
        void closed.then(registration.onClose);
    }
    return {
        listen,
        async close() {
            clearInterval(sweepTimer);
            await Promise.allSettled([...apps].map(app => app.stop()));
            for (const { base, id } of instances.values()) unregisterServer(base, id);
        }
    };
}
