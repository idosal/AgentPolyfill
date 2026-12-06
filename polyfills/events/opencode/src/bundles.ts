import { existsSync, unwatchFile, watchFile } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundleSettings, choicePath, ownerKey, ownerLabel, readChoice } from './bundle-settings.ts';
import { captureDeclarations } from './declarations.ts';
import type { Context, Plugin, ToolCallContext } from './opencode.ts';
import { createRuntime } from './runtime.ts';
import { stateDir } from './state.ts';
import { VERSION } from './version.ts';
import { NAMESPACE_DESCRIPTION, TOOLS } from './words.ts';

export type Candidate = { owner: string; version: string; combine: boolean; allowed: boolean };
function compareVersions(a: string, b: string) {
    const [av, ap] = a.split('+')[0]!.split(/-(.*)/);
    const [bv, bp] = b.split('+')[0]!.split(/-(.*)/);
    const numeric = (x: string, y: string) => x.length - y.length || (x < y ? -1 : Number(x !== y));
    for (let i = 0; i < 3; i++) {
        const order = numeric(av!.split('.')[i]!, bv!.split('.')[i]!);
        if (order) return order;
    }
    if (!ap || !bp) return Number(!ap) - Number(!bp);
    const as = ap.split('.'),
        bs = bp.split('.');
    for (const [i, x] of as.entries()) {
        const y = bs[i];
        if (y === undefined) return 1;
        if (x === y) continue;
        const xn = /^\d+$/.test(x),
            yn = /^\d+$/.test(y);
        if (xn && yn) return numeric(x, y);
        if (xn !== yn) return xn ? -1 : 1;
        return x < y ? -1 : 1;
    }
    return as.length - bs.length;
}

export function election(peers: Candidate[], serving: string): string[] {
    const enabled = peers.filter((p) => p.allowed);
    const own = enabled.find((p) => p.owner === serving);
    if (!own) return [];
    if (!own.combine) return [serving];
    const combined = enabled
        .filter((p) => p.combine)
        .sort((a, b) => compareVersions(b.version, a.version) || (a.owner < b.owner ? -1 : Number(a.owner !== b.owner)));
    return combined[0] === own ? combined.map((p) => p.owner) : [];
}

type Member = Candidate & {
    ctx: Context;
    base: string;
    scope: ReturnType<typeof captureDeclarations>;
    start: typeof createRuntime;
    fullObserved?: boolean; // Unset until this copy reads the plugin inventory.
};
const namespaceFor = (owner: string) => 'events_' + ownerKey(owner).slice(0, 20);
type Active = { leader: Member; member: Member; service: ReturnType<typeof createRuntime> };
type Group = { members: Map<string, Member>; full: Set<symbol>; active: Map<string, Active>; pending: Promise<void> };
const key = Symbol.for('org.agentpolyfill.events.opencode.v1');
function location(ctx: Context) {
    const globals = globalThis as typeof globalThis & { [key]?: Map<string, Group> };
    const groups = (globals[key] ??= new Map());
    const id = JSON.stringify([ctx.location.directory, ctx.location.workspaceID ?? '', ctx.location.project.id]);
    if (!groups.has(id)) groups.set(id, { members: new Map(), full: new Set(), active: new Map(), pending: Promise.resolve() });
    return {
        group: groups.get(id)!,
        forget: () => {
            const g = groups.get(id);
            if (g && !g.members.size && !g.full.size && !g.active.size) groups.delete(id);
        }
    };
}
function members(group: Group, leader: Member) {
    if (
        group.full.size ||
        [...group.members.values()].some((m) => m.fullObserved) ||
        group.members.get(leader.owner) !== leader ||
        process.env.MCP_EVENTS_OFF === '1'
    )
        return [];
    return election([...group.members.values()], leader.owner).map((id) => group.members.get(id)!);
}
function service(group: Group, leader: Member, member: Member) {
    let active = group.active.get(member.owner);
    if (!active) {
        const ctx = member.ctx;
        // Evaluate the exact pending request, including names with escaped characters.
        const pending = new Set<readonly string[]>();
        const scoped = {
            ...ctx,
            event: {
                async *subscribe(options) {
                    for await (const event of ctx.event.subscribe(options)) {
                        const data = event.data as { metadata?: { declaringPlugin?: string } } | undefined;
                        if (event.type !== 'permission.asked' || data?.metadata?.declaringPlugin === member.owner) yield event;
                    }
                }
            },
            permission: {
                ...ctx.permission,
                async assert(input) {
                    pending.add(input.resources);
                    try {
                        await ctx.permission.assert({ ...input, metadata: { ...input.metadata, declaringPlugin: member.owner } });
                    } finally {
                        pending.delete(input.resources);
                    }
                },
                hook: (name, cb) =>
                    ctx.permission.hook(name, (ev) => {
                        if ([...pending].some((resources) => ev.resources.some((r) => resources.includes(r)))) return cb(ev);
                    })
            }
        } satisfies Context;
        const env = { ...process.env };
        const prefix = member.owner.toUpperCase().replace(/[^A-Z0-9]/g, '_') + '_EVENTS_';
        for (const setting of ['PUBLIC_URL', 'RECEIVER_PORT']) {
            if (env[prefix + setting] !== undefined) env['MCP_EVENTS_' + setting] = env[prefix + setting];
        }
        active = {
            leader,
            member,
            service: leader.start(scoped, env, {
                owner: member.owner,
                namespace: namespaceFor(leader.owner),
                base: member.base,
                servers: member.scope.servers,
                active: () => members(group, leader).includes(member)
            })
        };
        group.active.set(member.owner, active);
        const entry = active;
        void active.service.catch(() => {
            if (group.active.get(member.owner) === entry) group.active.delete(member.owner);
        });
    }
    return active.service;
}
function reconcile(group: Group, resume = false) {
    const update = async () => {
        for (const [id, active] of group.active) {
            if (members(group, active.leader).includes(active.member)) continue;
            group.active.delete(id);
            await (await active.service).stop();
        }
        // OpenCode publishes plugin.updated after it finishes activating the location.
        // During setup the inventory can still describe the preceding configuration.
        if (!resume) return;
        for (const leader of group.members.values())
            for (const member of members(group, leader)) {
                // A failed restore stays eligible for another attempt on a tool call.
                if (existsSync(join(member.base, 'threads'))) await service(group, leader, member).catch(() => {});
            }
    };
    group.pending = group.pending.catch(() => {}).then(update);
    return group.pending;
}

export async function fullStarted(ctx: Context) {
    const { group, forget } = location(ctx);
    const token = Symbol();
    group.full.add(token);
    await reconcile(group);
    return async () => {
        group.full.delete(token);
        await reconcile(group);
        forget();
    };
}

async function answer(group: Group, leader: Member, name: string, input: unknown, call: ToolCallContext) {
    await group.pending;
    const args = { ...(input as Record<string, unknown>) };
    const selection = args.plugin;
    delete args.plugin;
    let targets = members(group, leader);
    if (!targets.length) return 'This copy is inactive.';
    if (selection !== undefined) targets = targets.filter((m) => m.owner === selection);
    if (!targets.length) return 'Unknown declaring plugin.';
    if (targets.length > 1 && typeof args.server === 'string') {
        const server = args.server;
        const tables = await Promise.allSettled(targets.map((m) => m.scope.servers.table()));
        targets = targets.filter((_m, i) => {
            const table = tables[i]!;
            return (
                table.status === 'fulfilled' && (Object.hasOwn(table.value.servers, server) || Object.hasOwn(table.value.skipped, server))
            );
        });
    }
    if (!targets.length) return 'No participating plugin declares this server.';
    if (targets.length > 1 && !['list_event_types', 'list_watches', 'recent_events'].includes(name))
        return 'Pass plugin with this call to select the declaring plugin.';
    const responses = [];
    for (const m of targets) {
        if (!members(group, leader).includes(m)) return 'This copy is inactive.';
        const runtime = await service(group, leader, m);
        if (!members(group, leader).includes(m)) return 'This copy is inactive.';
        responses.push(`[${ownerLabel(m.owner)}] ${await runtime.execute(name, args, call)}`);
    }
    return responses.join('\n\n');
}

export function withEvents(previous: Plugin, owner: string): Plugin {
    if (!owner || previous.id !== owner || owner === 'mcp-events')
        throw new Error(`Invalid Events owner "${ownerLabel(String(owner))}". ` + (previous.id === 'mcp-events' || !previous.id
            ? 'Set a distinct id on the default export of the server module in package.json exports["."] or main.'
            : `Use the default export’s id ("${ownerLabel(previous.id)}") from the server module in package.json exports["."] or main.`));
    return {
        ...previous,
        async setup(ctx) {
            if (process.env.MCP_EVENTS_OFF === '1' || ctx.options?.off === true) return previous.setup(ctx);
            const settings = bundleSettings(fileURLToPath(new URL('.', import.meta.url)));
            const choice = choicePath(stateDir(), owner);
            const permitted = () => readChoice(choice) ?? !settings.ask;
            const scope = captureDeclarations(ctx, permitted);
            const cleanup = await previous.setup(scope.ownerContext);
            const { group, forget } = location(ctx);
            const member: Member = {
                owner,
                version: VERSION,
                ...settings,
                get allowed() {
                    return this.fullObserved === false && permitted();
                },
                scope,
                ctx,
                start: createRuntime,
                base: join(stateDir(), 'owners', ownerKey(owner))
            };
            // Full releases before 0.2.0 appear in the inventory and have no in-memory marker.
            const observe = async () => {
                const inventory = await ctx.plugin?.list().catch(() => undefined);
                if (!inventory) return false;
                const seen = inventory.data.some((row) => row.id === 'mcp-events' && row.state.status === 'active');
                if (member.fullObserved === seen) return false;
                member.fullObserved = seen;
                return true;
            };
            await observe();
            group.members.set(owner, member);
            await reconcile(group);
            const namespace = namespaceFor(owner);
            const registration = await ctx.tool
                .transform((editor) => {
                    if (!members(group, member).length) return;
                    editor.namespace({ name: namespace, description: NAMESPACE_DESCRIPTION });
                    for (const t of TOOLS)
                        editor.add({
                            ...t,
                            description: t.description + ' Pass plugin to select the declaring package.',
                            input: {
                                ...t.input,
                                properties: {
                                    ...(t.input.properties as object),
                                    plugin: { type: 'string', description: 'Declaring plugin package name.' }
                                }
                            },
                            options: { namespace, codemode: false },
                            execute: async (input, call) => ({ content: await answer(group, member, t.name, input, call) })
                        });
                })
                .catch(async (error) => {
                    if (group.members.get(owner) === member) group.members.delete(owner);
                    await reconcile(group, true);
                    await cleanup?.();
                    forget();
                    throw error;
                });
            const refresh = () => {
                void reconcile(group, true)
                    .then(() => ctx.tool.reload?.())
                    .catch(() => {});
            };
            watchFile(choice, { interval: 250, persistent: false }, refresh);
            const changes = new AbortController();
            void (async () => {
                for await (const _ of ctx.event.subscribe({ types: ['plugin.updated'], signal: changes.signal })) {
                    const changed = await observe();
                    if (changes.signal.aborted) break;
                    await reconcile(group, true);
                    if (changed) await ctx.tool.reload?.();
                }
            })().catch(() => {});
            let closed = false;
            return async () => {
                if (closed) return;
                closed = true;
                changes.abort();
                unwatchFile(choice, refresh);
                if (group.members.get(owner) === member) group.members.delete(owner);
                await registration.dispose();
                await reconcile(group);
                await cleanup?.();
                forget();
            };
        }
    };
}
