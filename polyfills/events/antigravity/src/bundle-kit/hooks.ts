import { existsSync, lstatSync, mkdirSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import { enabledFullInstallation } from './inventory.ts';
import type { Policy } from './index.ts';
import type { Emit, Handler, HookInput, Service } from './types.ts';
import { ownerScope, type View } from './view.ts';

const LET_BE = { decision: 'allow' };

// Workspace installations do not appear in the global registry. Hooks see the mounted roots.
export function workspaceStatus(input: HookInput, switches: View['switches'], fullName: string) {
    if (input.workspacePaths === undefined) return;
    if (!Array.isArray(input.workspacePaths)) return 'unverified';
    for (const workspace of input.workspacePaths) {
        if (typeof workspace !== 'string' || !isAbsolute(workspace)) return 'unverified';
        try {
            const agents = join(workspace, '.agents');
            const parent = lstatSync(agents, { throwIfNoEntry: false });
            if (!parent) continue;
            if (!parent.isDirectory()) return 'unverified';
            const dir = join(agents, 'plugins');
            if (!lstatSync(dir, { throwIfNoEntry: false })) continue;
            const root = realpathSync(dir);
            if (root !== join(realpathSync(workspace), '.agents/plugins')) return 'unverified';
            const entries = readdirSync(dir);
            if (entries.length > 512) return 'unverified';
            if (entries.some(item => enabledFullInstallation(join(root, item), switches, fullName, true))) return 'full';
        } catch { return 'unverified'; }
    }
}

export const workspaceWarning = (label: string) =>
    label + ' cannot confirm the workspace plugins, so check the workspace paths and open the .agents/plugins directory in each one.';

export async function bundleHook(kit: Policy, service: Service, s: View | undefined, mode: string, input: HookInput, attended: boolean, emit: Emit, reason?: string) {
    const { host, options, offer, serverName, gateBase, appNotice, question } = kit;
    const { label } = options.family;
    const id = host.conversationId(input?.conversationId);
    const gate = mode === 'gate';
    if (!id) return emit(gate ? LET_BE : {});
    const notice = (text: string) => emit({ injectSteps: [{ systemMessage: { systemMessage: '', metadata: { user_markdown: text } } }] });
    if (!s) {
        if (mode === 'start' && reason && workspaceStatus(input, {}, options.family.full) !== 'full') return notice(reason);
        return emit(gate ? LET_BE : {});
    }
    const block = join(s.base, 'workspace-full', id);
    const workspace = workspaceStatus(input, s.switches, options.family.full);
    if (workspace) {
        mkdirSync(dirname(block), { mode: 0o700, recursive: true });
        writeFileSync(block, workspace === 'full' ? '' : workspace, { mode: 0o600 });
        if (existsSync(join(gateBase(s), 'tickets'))) host.revokeConversation(gateBase(s), id);
        if (workspace === 'unverified' && s.self.permitted) {
            const why = workspaceWarning(label);
            kit.warn(why);
            if (mode === 'start') return notice(why);
        }
        return emit(gate ? LET_BE : {});
    }
    if (existsSync(block)) {
        if (!Array.isArray(input.workspacePaths)) return emit(gate ? LET_BE : {});
        rmSync(block, { force: true });
    }
    const server = serverName(s.owner);
    const surface = host.surfaceOf(input.transcriptPath);
    const interactive = attended && surface === 'cli';
    const canServeAsked = interactive || surface === 'app';
    if (mode === 'start') {
        if (reason && !s.self.permitted) return notice(reason);
        if (offer(s, interactive)) return emit({ injectSteps: [{ systemMessage: { systemMessage: 'Call mcp_' + server + '_enable to offer ' + label + ' for ' + s.owner + ' through the approval card.' } }] });
        if (surface === 'app' && s.self.ask && !s.self.permitted && await appNotice(s.base, s.owner, s.self.entry, markdown =>
            emit({ injectSteps: [{ systemMessage: { systemMessage: '', metadata: { user_markdown: markdown } } }] }))) return;
        return emit({});
    }
    if (gate) {
        const call = host.identify(input, kit.names, server);
        if (!call || input.toolCall?.name !== 'mcp_' + server + '_' + call.tool) return emit(LET_BE);
        if (call.tool === 'enable') {
            const enable: Handler = async args => {
                const card = !Object.keys(args).length && offer(s, interactive) && await question(s.base, s.owner, true, s.self.entry);
                return card ? { ask: card.reason, digest: host.callDigest('enable', args), meta: { generation: card.generation, surface: 'cli' } }
                    : { deny: `No pending ${label} choice.` };
            };
            return emit(await host.answerHook(input, { enable }, gateBase(s), Date.now(), server));
        }
        if (!s.self.permitted || (s.self.ask && !canServeAsked)) return emit(LET_BE);
        let members = [s.self];
        const listing = s.listing;
        if (listing) {
            const held = [];
            for (const copy of s.copies) {
                if (copy.permitted && (!copy.ask || canServeAsked) && (copy.owner === s.owner || copy.combine && s.self.combine) &&
                    (await listing.read(copy.owner))?.holder === s.owner) held.push(copy);
            }
            // Sibling transports may advertise tools together. Only a conversation claim permits service.
            if (held.length) members = held;
            else if (await listing.read(s.owner)) return emit(LET_BE);
        }
        const owners = members.map(copy => ownerScope(s, copy));
        const publisher = s.copies.find(copy => typeof call.args.server === 'string' && Object.hasOwn(copy.plugin.entries, call.args.server));
        const rules = service.handlers(publisher?.owner ?? s.owner, owners);
        return emit(await host.answerHook(input, rules, gateBase(s), Date.now(), server));
    }
    if (existsSync(join(gateBase(s), 'tickets'))) host.revokeConversation(gateBase(s), id);
    if (mode !== 'pre-invocation' || !s.self.permitted) return emit({});
    if (service.preInvocation) return service.preInvocation(s, id, canServeAsked, emit);
    return emit({});
}
