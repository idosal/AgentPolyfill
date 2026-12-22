import { createHash } from 'node:crypto';
import { warn } from '../../../events/copilot/src/bundle-kit/diagnostics.ts';
import { isDeepStrictEqual } from 'node:util';
import type { BundleOptions, BundleSession, Dispatch, OwnerScope } from '../../../events/copilot/src/bundle-kit/index.ts';
import { localLock } from '../../../events/copilot/src/bundle-kit/bundle-lock.ts';
import { readPluginServer } from '../../../events/copilot/src/bundle-kit/servers.ts';
import { isThePersons, sendWake } from '../../../events/copilot/src/waker.ts';
import { fallbackGroup, prepareGroup, storeBase } from '../../codex/src/bundle-store.ts';
import { TaskApp } from '../../core/src/app.ts';
import { DEFAULT_TOOL_NAMES } from '../../core/src/identity.ts';
import { secrets } from '../../core/src/untrusted.ts';
import { mergeServerTables, type ServerTable } from '../../core/src/upstream.ts';
import { ask, result, VERSION, type Invocation, type Session } from './main.ts';
import { tasks } from './tasks-family.ts';

type Json = Record<string, unknown>;
export type TasksSession = BundleSession & Session;
type Context = Parameters<BundleOptions<TasksSession>['serve']>[0];

function namesFor(leader: string) {
    const owner = /^[a-z0-9][a-z0-9-]{0,38}$/.test(leader) ? leader
        : 'p_' + createHash('sha256').update(leader).digest('hex').slice(0, 36);
    const clientName = owner + '_tasks';
    const toolNames = Object.fromEntries(Object.keys(DEFAULT_TOOL_NAMES).map(name => [name, clientName + '_' + name]));
    return { displayName: leader + ' Tasks', toolNames, clientName };
}

export function bundledTools(leader: string, owners: string[], dispatch: Dispatch) {
    // Copilot takes tool definitions before the session returns its server inventory.
    const identity = namesFor(leader);
    const catalog = new TaskApp({ identity, base: '', table: { servers: {}, skipped: {} },
        clientInfo: { name: identity.clientName, version: VERSION }, wake: async () => ({ ok: false, why: 'No joined session' }) });
    return catalog.tools().map(tool => ({
        name: tool.name, description: 'Tasks for ' + owners.join(', ') + '. ' + tool.description,
        parameters: tool.inputSchema,
        ...(tool.annotations?.readOnlyHint === true ? { skipPermission: true } : {}),
        handler: (args: Json, invocation?: Invocation) => dispatch(tool.name, { args: args ?? {}, invocation })
    }));
}

// Collect secrets used in an admitted declaration, including variables embedded in a path or argument.
async function ownerTable(owner: OwnerScope, home: string): Promise<ServerTable> {
    const table: ServerTable = { servers: Object.create(null), skipped: {} };
    for (const [name, config] of Object.entries(await owner.declaredServers(table.skipped))) {
        const row = { name, enabled: true, source: 'plugin', sourcePlugin: owner.owner, sourcePluginVersion: owner.plugin.version };
        const used = new Set<string>();
        const checked = readPluginServer(tasks.label, row, [owner.plugin], home, process.env, used, tasks.full, owner.plugin);
        // The kit omits the live RPC's plugin id from its startup handoff. Compare the transport
        // and retain the identity from declaredServers(), which rechecked the current installation.
        if (!checked || 'skip' in checked || !isDeepStrictEqual(config, { ...checked, pluginIdentity: config.pluginIdentity })) {
            table.skipped[name] = `Copilot could not confirm the current ${name} server entry, so open /mcp to check its configuration.`;
            warn(table.skipped[name]);
            continue;
        }
        if ('url' in config) {
            if (!URL.canParse(config.url)) continue;
            const url = new URL(config.url);
            secrets.add(url.username, url.password, ...url.searchParams.values(), ...Object.values(config.headers ?? {}));
        } else secrets.add(...Object.values(config.env ?? {}));
        secrets.add(...used);
        table.servers[name] = config;
    }
    return table;
}

async function inventory(owners: OwnerScope[], home: string) {
    const members = [];
    for (const owner of owners) {
        if (await owner.allowed()) members.push({ owner: owner.owner, key: owner.key, table: await ownerTable(owner, home) });
    }
    const { table, sourceOf } = mergeServerTables(members);
    const keys = new Map(members.map(m => [m.owner, m.key]));
    const sources = Object.fromEntries(Object.keys(table.servers).map(label => {
        const source = sourceOf(label)!;
        return [label, { owner: keys.get(source.owner)!, name: source.name }];
    }));
    return { table, sources, members: members.map(m => m.key) };
}

export async function serveTasks({ home, session, leader, owners, onStop }: Context): Promise<Dispatch> {
    const id = session.sessionId.toLowerCase();
    const identity = namesFor(leader);
    const clientInfo = { name: identity.clientName, version: VERSION };
    const self = owners.find(o => o.owner === leader)!;
    // A host without shared claims can have several independent groups in the same session.
    const release = self.combine && localLock(tasks, home, id, 'store/combined');
    const group = release ? 'combined' : fallbackGroup(owners.map(o => o.key));
    let snapshot: Awaited<ReturnType<typeof inventory>> | undefined;
    let app: TaskApp | undefined;
    let stopped = false;
    let visible = session.capabilities?.ui?.elicitation === true;
    let pending: Promise<void> = Promise.resolve();

    class ScopedTasks extends TaskApp {
        // Polls and cancellations also reuse connections between Copilot tool calls.
        override async connection(name: string, refreshTools = false) {
            await refresh();
            return this.active ? super.connection(name, refreshTools) : undefined;
        }
    }

    // Serialize store transfers and release the old poller before opening its successor.
    function refresh() {
        const next = pending.then(async () => {
            if (stopped) return;
            const current = await inventory(owners, home);
            if (isDeepStrictEqual(current, snapshot)) return;
            await app?.stop();
            app = undefined;
            snapshot = undefined;
            if (stopped || !current.members.length) return;
            const base = self.combine ? await prepareGroup(home, id, group, current.members, current.sources)
                : storeBase(home, self.key, id);
            const nextApp = new ScopedTasks({ host: 'GitHub Copilot', base, identity: { ...identity, storeBase: base },
                table: current.table, clientInfo, requireOwner: true, holdsSecret: value => secrets.holds(value),
                async wake(thread, text) {
                    await refresh();
                    if (!nextApp.active || thread !== id) return { ok: false, why: 'Tasks access ended.' };
                    return sendWake({ send: options => session.send({ ...options, source: 'automation-' + clientInfo.name,
                        clientTurnId: options.clientTurnId?.replace(/^mcp-events-/, clientInfo.name + '-') }) }, text);
                }
            });
            snapshot = current;
            app = nextApp;
            app.noteTurn(id, { visible });
        });
        pending = next.catch(() => {});
        return next;
    }

    const offMessage = session.on('user.message', event => {
        if (isThePersons(event.data, event.agentId)) {
            visible = true;
            app?.noteTurn(id, { visible, userStarted: true });
        }
    });
    const offConfig = session.on('session.mcp_server_status_changed', () => { void refresh().catch(() => {}); });
    onStop(async () => {
        stopped = true;
        offMessage();
        offConfig();
        try { await pending; await app?.stop(); } finally { if (release) release(); }
    });
    await refresh();
    return async (name, input) => {
        const { args, invocation } = input as { args: Json; invocation?: Invocation };
        if (invocation?.sessionId?.toLowerCase() !== id || invocation.agentId) {
            return result({ text: 'Tasks needs a call from the joined Copilot session’s main agent.', isError: true });
        }
        await refresh();
        const current = app;
        if (!current) return result({ text: 'Tasks access ended.', isError: true });
        const deadline = AbortSignal.timeout(120000);
        const signal = invocation.signal ? AbortSignal.any([deadline, invocation.signal]) : deadline;
        const askForm = ask(session, signal);
        const answer = await current.call(name, args, { meta: {}, revision: '2025-11-25', signal,
            async ask(...params) {
                await refresh();
                if (!current.active) return { action: 'cancel' };
                const answer = await askForm(...params);
                await refresh();
                return answer;
            }
        }, id);
        await refresh();
        if (!current.active) return result({ text: 'Tasks access changed during the call.', isError: true });
        if (!signal.aborted) answer.delivered?.();
        return result(answer);
    };
}
