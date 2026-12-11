import { configPath, readConfig } from '../../../server-cards/antigravity/src/antigravity.ts';
import { answerHook, digestOf, identify, ownArgs, readHookInput, redeemTicket, revokeConversation, surfaceOf, TICKET_ARG, writePrivate, type Surface } from '../../../server-cards/antigravity/src/gate.ts';
import { ProjectState } from '../../core/src/store.ts';
import { serve } from '../../codex/src/mcp-server.ts';
import type { Host } from './bundle-kit/types.ts';

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const conversationId = (v: unknown): string | undefined => typeof v === 'string' && UUID.test(v) ? v.toLowerCase() : undefined;
export const callDigest = (tool: string, args: Record<string, unknown>) => digestOf({ tool, args: ownArgs(args) });

export function redeemConversation(base: string, name: string, args: Record<string, unknown>, server: string, digest = callDigest(name, args)) {
    const r = redeemTicket(base, args[TICKET_ARG], name, digest, Date.now(), server);
    if (!r.ok) return r;
    const id = conversationId(r.conversationId);
    const s = r.meta?.surface;
    const surface: Surface = s === 'app' || s === 'cli' || s === 'ide' ? s : 'unknown';
    return id ? { ok: true as const, conversationId: id, surface, generation: r.meta?.generation } : { ok: false as const, why: 'the ticket has no UUID conversationId; no conversation was guessed' };
}

export const bundleHost: Host = {
    configPath, readConfig, writePrivate, conversationId, callDigest, ownArgs, readHookInput,
    surfaceOf, identify, answerHook, revokeConversation, redeemConversation, serve,
    localLock: (dir, label) => new ProjectState(dir, label, { dir })
};
