import { familyOff, type Family } from '../../../core/src/bundle/family.ts';
import type { captureDeclarations } from './declarations.ts';
import { election, type Candidate } from './election.ts';
import type { Context } from './opencode.ts';
import { permissionContext, type BundleSurface, type OwnerScope, type Runtime, type RuntimeScope } from './scope.ts';
import { ownerKey, type BundleOptions } from './settings.ts';

// The registry is shared by independently built copies, including copies that only carry the v1 fields.
export type Member = Candidate & {
    ctx: Context;
    base: string;
    scope: ReturnType<typeof captureDeclarations>;
    start?: BundleSurface['start'];
    environment?: BundleOptions['environment'];
    resume?: BundleOptions['resume'];
    name?: string;
    root?: string;
    folder?: string;
    fullObserved?: boolean;
};
type Active = { leader: Member; member: Member; service: Promise<Runtime> };
type Group = { members: Map<string, Member>; full: Set<symbol>; active: Map<string, Active>; pending: Promise<void> };

export function createRegistry(family: Family, options: BundleOptions) {
    const key = Symbol.for(`org.agentpolyfill.${family.key}.opencode.v1`);
    const namespaceFor = (owner: string) => family.key + '_' + ownerKey(owner).slice(0, 20);
    function location(ctx: Context) {
        const globals = globalThis as typeof globalThis & Record<symbol, Map<string, Group> | undefined>;
        const groups = (globals[key] ??= new Map());
        const id = JSON.stringify([ctx.location.directory, ctx.location.workspaceID ?? '', ctx.location.project.id]);
        if (!groups.has(id)) groups.set(id, { members: new Map(), full: new Set(), active: new Map(), pending: Promise.resolve() });
        const group = groups.get(id)!;
        return {
            group,
            forget() {
                if (!group.members.size && !group.full.size && !group.active.size && groups.get(id) === group) groups.delete(id);
            }
        };
    }

    function members(group: Group, leader: Member) {
        if (group.full.size || group.members.get(leader.owner) !== leader || familyOff(family, process.env)) return [];
        const peers = [...group.members.values()];
        if (peers.some(m => m.fullObserved)) return [];
        return election(peers, leader.owner).map(id => group.members.get(id)!);
    }

    function runtimeScope(group: Group, leader: Member, member: Member): RuntimeScope {
        return {
            owner: member.owner,
            id: member.owner,
            name: member.name ?? member.owner,
            root: member.root,
            folder: member.folder,
            namespace: namespaceFor(leader.owner),
            base: member.base,
            servers: member.scope.servers,
            active: () => members(group, leader).includes(member)
        };
    }

    async function service(group: Group, leader: Member, member: Member) {
        const active = group.active.get(member.owner);
        if (active) return active.service;
        if (!leader.start) throw Error('This copy has no owner runtime.');
        const ctx = permissionContext(member.ctx, member.owner);
        const env = (leader.environment ?? options.environment)?.(member.owner) ?? { ...process.env };
        const started = leader.start(ctx, env, runtimeScope(group, leader, member));
        const entry = { leader, member, service: started };
        group.active.set(member.owner, entry);
        void started.catch(() => {
            if (group.active.get(member.owner) === entry) group.active.delete(member.owner);
        });
        return started;
    }

    function reconcile(group: Group, resume = false) {
        const update = async () => {
            for (const [id, active] of group.active) {
                if (members(group, active.leader).includes(active.member)) continue;
                group.active.delete(id);
                await (await active.service).stop();
            }
            // OpenCode publishes plugin.updated once the location's configuration is active.
            if (!resume) return;
            for (const leader of group.members.values()) {
                const restore = leader.resume ?? options.resume;
                if (!restore || !leader.start) continue;
                for (const member of members(group, leader)) {
                    if (restore(member.base)) await service(group, leader, member).catch(() => {});
                }
            }
        };
        group.pending = group.pending.catch(() => {}).then(update);
        return group.pending;
    }

    function ownerScope(group: Group, leader: Member, member: Member): OwnerScope {
        const scope = runtimeScope(group, leader, member);
        return {
            ...scope,
            ctx: member.ctx,
            async service() {
                if (!scope.active()) throw Error('This copy is inactive.');
                return service(group, leader, member);
            }
        };
    }

    async function fullStarted(ctx: Context) {
        const { group, forget } = location(ctx);
        const token = Symbol();
        group.full.add(token);
        try {
            await reconcile(group);
        } catch (error) {
            group.full.delete(token);
            forget();
            throw error;
        }
        return async () => {
            group.full.delete(token);
            try { await reconcile(group); } finally { forget(); }
        };
    }

    return { fullStarted, location, members, namespaceFor, ownerScope, reconcile };
}
