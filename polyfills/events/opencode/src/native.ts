// Use the host's filtered catalog. A server advertising push is insufficient:
// OpenCode omits types whose arguments or payload it cannot validate.
import { isDeepStrictEqual } from 'node:util';
import { NAME } from '../../core/src/untrusted.ts';
import type { Context, Json, ToolCallContext } from './opencode.ts';

export const NATIVE_EVENTS_TOOL = 'opencode_list_mcp_events';
export type Request = { server: string; event: string; arguments?: Json; note?: string; maxAgeMs?: number };
type Automation = {
    id?: string;
    status?: string;
    trigger?: { type?: string; server?: string; event?: string; args?: unknown };
    action?: { type?: string; to?: { session?: string } };
};
const validID = (id: unknown): id is string => typeof id === 'string' && /^aut_[a-zA-Z0-9_-]{1,128}$/.test(id);
const stopped = 'The call ended or the server changed. No automation was requested.';
const uncertain = 'Error: OpenCode did not confirm the automation. Check /automation before retrying. No plugin watch was started.';

export function sameTrigger(w: { server?: string; event?: string; arguments?: unknown }, p: Request) {
    return w.server === p.server && w.event === p.event && isDeepStrictEqual(w.arguments ?? {}, p.arguments ?? {});
}

/**
 * Only an unavailable feature or an unsupported event can return undefined
 * (use the plugin). Never switch delivery after a denial or a lost create reply.
 * The public automation API has no invoking tool context and cannot create
 * event triggers. Calling the registered tools preserves OpenCode's own checks.
 */
export async function nativePush(
    ctx: Context, call: ToolCallContext, p: Request,
    guard: { active(): boolean; current(): Promise<boolean>; approve(): Promise<void> }
): Promise<string | undefined> {
    if (ctx.location.workspaceID || !NAME.test(p.server) || !NAME.test(p.event)) return;
    const tools = await ctx.tool.list();
    const tool = (id: string) => tools.find(t => t.id === id)?.execute;
    const catalog = tool(NATIVE_EVENTS_TOOL);
    const list = tool('automation_list');
    const create = tool('automation_create');
    if (!catalog || !list || !create) return;
    const live = () => !call.signal.aborted && guard.active();
    if (!live() || !await guard.current() || !live()) return stopped;

    let events: unknown;
    try {
        const { output } = await catalog({ server: p.server }, call);
        events = (output as { events?: unknown })?.events;
    } catch (e) {
        // A legacy server has no native Events connection. A policy refusal
        // or any other error is not evidence that the type needs a fallback.
        if (e instanceof Error && e.message === `MCP server "${p.server}" is not connected or sends no events`) return;
        return 'Error: OpenCode could not list this server’s events. No watch was started.';
    }
    if (!live()) return stopped;
    if (!Array.isArray(events)) return 'Error: OpenCode did not return an event catalog. No watch was started.';
    if (!events.some(t => t?.server === p.server && t.event === p.event)) return;

    // Reuse only the calling session's exact trigger. Never mutate an existing
    // automation, even if a new request has a different note or it is paused.
    const { output } = await list({}, call);
    const rows = (output as { automations?: Automation[] })?.automations;
    if (!Array.isArray(rows)) return 'Error: OpenCode did not return the automation list. No watch was started.';
    const existing = rows.find(a => a?.trigger?.type === 'event' && a.status !== 'done' &&
        a.action?.type === 'prompt' && a.action.to?.session === call.sessionID &&
        sameTrigger({ ...a.trigger, arguments: a.trigger.args }, p));
    if (existing) {
        const id = validID(existing.id) ? ' ' + existing.id : '';
        return `OpenCode automation${id} already covers this trigger for this session${existing.status === 'paused' ? ' (paused)' : ''}. Its settings are unchanged. Manage it with /automation.`;
    }
    // An automation cannot express a replay age limit.
    if (p.maxAgeMs !== undefined) return;
    if (!live()) return stopped;
    await guard.approve();
    if (!live() || !await guard.current() || !live()) return stopped;

    try {
        const result = await create({
            name: `Watch ${p.server} / ${p.event}`,
            trigger: { type: 'event', server: p.server, event: p.event, args: p.arguments ?? {} },
            action: { type: 'prompt', prompt: p.note?.trim() || 'Report the new event to the user.', to: { session: call.sessionID } }
        }, call);
        const id = (result.output as Automation)?.id;
        if (!validID(id)) return uncertain;
        return `OpenCode created automation ${id} for ${p.server} / ${p.event} by push to this session. Manage it with /automation or automation_delete. No plugin watch was started.`;
    } catch {
        return uncertain;
    }
}
