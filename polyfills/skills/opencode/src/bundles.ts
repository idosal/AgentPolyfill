import { isDeepStrictEqual } from 'node:util';
import type { BundleSurface, Context as KitContext, Plugin, RuntimeScope } from '../../../events/opencode/src/bundle-kit/index.ts';
import { ownerKey } from '../../../events/opencode/src/bundle-kit/settings.ts';
import { mergeServerTables, type ServerTable } from '../../core/src/upstream.ts';
import type { Context } from './opencode.ts';
import { createRuntime, makeLog } from './runtime.ts';
import { kitFor } from './skills-family.ts';
import { toolsFor, type Names } from './words.ts';

const kit = kitFor(import.meta.url);
const emptyTable = (): ServerTable => ({ servers: Object.create(null), skipped: Object.create(null) });

function namesFor(scope: RuntimeScope): Names {
    const prefix = 'skills_' + ownerKey(scope.owner).slice(0, 20);
    const ns = scope.namespace;
    return {
        prefix, client: prefix,
        actions: { load: prefix + '_load', crossServer: prefix + '_cross_server' },
        tool: { list: ns + '_list_skills', load: ns + '_load_skill', read: ns + '_read_skill_file', dir: ns + '_list_skill_directory' }
    };
}

type Running = Awaited<ReturnType<typeof createRuntime>>;
type Member = {
    ctx: Context; env: NodeJS.ProcessEnv; scope: RuntimeScope;
    current?: { runtime: Running; table: ServerTable };
};

// A surface belongs to one wrapper setup at one OpenCode location. The kit starts
// and stops its members. Only tables from those members participate in naming.
function surface(): BundleSurface {
    const members = new Set<Member>();
    let pending: Promise<unknown> = Promise.resolve();
    function serial<T>(work: () => Promise<T>) {
        const next = pending.then(work, work);
        pending = next;
        return next;
    }

    async function stop(member: Member) {
        const current = member.current;
        if (!current) return;
        member.current = undefined;
        await current.runtime.stop();
    }

    async function refresh() {
        const snapshots = await Promise.all([...members].filter(m => m.scope.active()).map(async member => ({
            member, owner: member.scope.owner, table: await member.scope.servers.table()
        })));
        const active = snapshots.filter(s => members.has(s.member) && s.member.scope.active());
        const merged = mergeServerTables(active);
        for (const { member, owner } of active) {
            const table = emptyTable();
            const sources = new Map<string, string>();
            const labels = new Map<string, string>();
            for (const kind of ['servers', 'skipped'] as const) {
                for (const label of Object.keys(merged.table[kind])) {
                    const source = merged.sourceOf(label)!;
                    if (source.owner !== owner) continue;
                    sources.set(label, source.name);
                    labels.set(source.name, label);
                    if (kind === 'servers') table.servers[label] = merged.table.servers[label]!;
                    else table.skipped[label] = merged.table.skipped[label]!;
                }
            }
            if (isDeepStrictEqual(member.current?.table, table)) continue;
            await stop(member);
            if (!member.scope.active()) continue;
            const names = namesFor(member.scope);
            const runtime = await createRuntime(member.ctx, member.env, {
                names, log: makeLog(member.scope.base), storagePrefix: names.prefix + '/',
                active: () => member.scope.active() && member.current?.table === table,
                sourceName: label => sources.get(label)!, presentedName: name => labels.get(name) ?? name,
                async checkLoad(label) {
                    const latest = await member.scope.servers.table();
                    if (!isDeepStrictEqual(latest.servers[sources.get(label)!], table.servers[label]))
                        throw Error('The server declaration changed while waiting for approval.');
                }
            });
            member.current = { runtime, table };
            if (member.scope.active()) {
                void runtime.app.start(table).catch(error => {
                    makeLog(member.scope.base)(String(error));
                    return serial(async () => { if (member.current?.runtime === runtime) await stop(member); });
                });
            }
        }
        return merged;
    }

    return {
        description: "Skills served by participating plugins' MCP servers. Load a listed skill by its server and URI.",
        tools: toolsFor({ server: 'The server name shown by list_skills.', publishers: "the participating plugins' MCP servers", loadAction: '' }),
        async start(ctx, env, scope) {
            // OpenCode supplies the skill registry and execute.before hook on this context.
            const member: Member = { ctx: ctx as KitContext & Context, env, scope };
            members.add(member);
            const dispose = async () => {
                members.delete(member);
                await serial(async () => {
                    await stop(member);
                    if (members.size) await refresh();
                });
            };
            try { await serial(refresh); }
            catch (error) { await dispose(); throw error; }
            // An initial plugin.updated may precede the host applying MCP declarations.
            // Waiting outside setup lets the host finish activation even for an empty owner.
            if (!Object.keys(member.current?.table.servers ?? {}).length) {
                void scope.servers.applied().then(() => {
                    if (members.has(member) && scope.active()) return serial(refresh);
                }).catch(error => makeLog(scope.base)(String(error)));
            }
            return {
                async execute(name, input, call) {
                    const current = member.current;
                    if (!current || !scope.active()) return 'This copy is inactive.';
                    return current.runtime.execute(name, input, call);
                },
                stop: dispose
            };
        },
        async serve(scopes, name, input, call) {
            const services = await Promise.all(scopes.map(s => s.service()));
            const merged = await serial(refresh);
            const server = (input as { server?: unknown } | null)?.server;
            const source = typeof server === 'string' ? merged.sourceOf(server) : undefined;
            if (server !== undefined && !source) return 'No participating plugin declares this server.';
            if (!source && name !== 'list_skills') return 'A server from list_skills is required.';
            const answers: Promise<string>[] = [];
            for (const [i, scope] of scopes.entries()) {
                if (!scope.active() || (source && source.owner !== scope.owner)) continue;
                answers.push(services[i]!.execute(name, input, call));
            }
            return (await Promise.all(answers)).join('\n\n') || 'This copy is inactive.';
        }
    };
}

export function withSkills(previous: Plugin, owner: string): Plugin {
    return { ...previous, setup: ctx => kit.withServer(surface())(previous, owner).setup(ctx) };
}
