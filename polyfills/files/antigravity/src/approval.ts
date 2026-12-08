// The question before a call, as Antigravity shows it, and the ticket that carries its answer to the plugin's
// server. Antigravity's MCP client answers every form request with "cancel", so the question goes through the
// plugin's PreToolUse hook instead (`force_ask`: Antigravity's own approval card, which ignores remembered
// permissions), with a one-use ticket for exactly the call it shows (../../../server-cards/antigravity/src/gate.ts).
// The server calls the tool only with that ticket, and only if nothing the question showed has changed.

import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, renameSync, rmSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { answerHook, identify, digestOf, ownArgs, redeemTicket, surfaceOf, TICKET_ARG, TICKET_TTL_MS, type Handler, type HookInput, type Ticket, type Verdict } from '../../../server-cards/antigravity/src/gate.ts';
import { LocalError, secrets } from '../../../tasks/core/src/untrusted.ts';
import { isHttp, toolAllowed, type ServerTable } from '../../../tasks/core/src/upstream.ts';
import type { AppOptions } from '../../core/src/app.ts';
import { FilesConnection } from '../../core/src/connection.ts';
import { inspectFile, prepare, type Prepared } from '../../core/src/upload.ts';
import { LIMITS, mb } from '../../core/src/download.ts';
import { hideTargets, holdsSecret, type TargetMemory } from '../../core/src/secrets.ts';
import { exactly } from '../../core/src/names.ts';

type Json = Record<string, unknown>;
/** This plugin's MCP server, as Antigravity names it: `<plugin>_<key in plugin/mcp_config.json>`. */
export const SERVER = 'mcp-files_files';
export const CALL = 'call_file_tool';
/**
 * The most of the arguments the card shows. The CLI's card shows a question's first two lines and hides the rest
 * (CLI 1.5.17), so the arguments are all on the second line, and a call whose arguments are longer is refused.
 */
export const MAX_ARGS = 400;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOOL_NAME = /^[A-Za-z0-9_.\/-]{1,128}$/;

export type Settings = Pick<AppOptions, 'downloads' | 'allowed' | 'limits'>;

/** The settings as plain values, the same each time they are the same: what is compared, and what a ticket is for. */
export const settingsKey = (s: Settings) => ({ downloads: s.downloads, allowed: s.allowed ? [...s.allowed].sort() : null, limits: s.limits ?? LIMITS });

// Tickets cross processes. Bind every localPath handle to the same file revision
// in both processes, and check that the live tool schema assigned exactly these handles.
function fileHandles(value: unknown, at: string[] = []): { at: string[]; path: string; revision: string }[] {
    if (typeof value !== 'object' || value === null) return [];
    const entries = Object.entries(value);
    if (entries.length === 1 && entries[0]![0] === 'localPath' && typeof entries[0]![1] === 'string')
        return [{ at, ...inspectFile(entries[0]![1]) }];
    return entries.flatMap(([key, child]) => fileHandles(child, [...at, key]));
}
export function proposedBinding(args: Json) {
    const handles = fileHandles(args.arguments);
    return handles.length ? createHash('sha256').update(JSON.stringify(handles.map(f => [f.at, f.path, f.revision]))).digest('hex') : '';
}

/** What the ticket is for: the call, the server as it is configured (its tool lists included), and where and how much is saved. */
export function callDigest(args: Json, table: ServerTable, s: Settings, binding = proposedBinding(args)): string {
    const own = ownArgs(args);
    const server = typeof own.server === 'string' ? own.server : '';
    return digestOf({ tool: CALL, args: own, server: Object.hasOwn(table.servers, server) ? table.servers[server] : null, ...settingsKey(s), binding });
}

/** The question, or why the call can't be put to the person whole. */
export function question(args: Json, table: ServerTable, s: Settings, memory?: TargetMemory, displayName = 'mcp-files', summary: Prepared['summary'] = []): { ask: string } | { deny: string } {
    const { server, tool, arguments: given = {} } = ownArgs(args) as { server?: unknown; tool?: unknown; arguments?: unknown };
    const no = (why: string) => ({ deny: `${why} The tool was not called.` });
    const hide = (text: string) => secrets.scrub(hideTargets(text, memory?.targets ?? []));
    const hidden = () => no('The call holds one of the secrets from your configuration or an earlier download, so the question could not show it.');
    if (holdsSecret([server, tool, given], hide)) return hidden();
    if (typeof server !== 'string' || !Object.hasOwn(table.servers, server)) {
        const why = typeof server === 'string' && Object.hasOwn(table.skipped, server) ? table.skipped[server] : undefined;
        return no(why ? `${server} is left alone: ${why}.` : `No server of that name is available (list_file_servers lists the ones ${displayName} can use).`);
    }
    if (typeof tool !== 'string' || !TOOL_NAME.test(tool)) return no('That is not a tool name.');
    if (typeof given !== 'object' || given === null || Array.isArray(given)) return no('arguments must be an object.');
    const cfg = table.servers[server]!;
    if (!toolAllowed(cfg, tool)) return no(`The server configuration doesn't let Antigravity use ${tool} on ${server} (enabledTools / disabledTools), so it isn't used here either.`);
    const shown = exactly(JSON.stringify(given));
    if (holdsSecret(shown.text, hide)) return hidden();
    const detail = summary.length ? ' Send ' + exactly(JSON.stringify(summary)).text + '. The server may name storage to receive the bytes.' : '';
    if (shown.text.length + detail.length > MAX_ARGS) return no(`The arguments are too long for Antigravity's approval card to show whole (${shown.text.length} characters as shown; at most ${MAX_ARGS}).`);
    const limits = s.limits ?? LIMITS;
    const own = isHttp(cfg) ? [`${server}'s own address`] : [];
    const where = s.allowed ? `only from ${[...s.allowed, ...own].join(' or ') || 'nowhere, as MCP_FILES_ORIGINS lists no address'}` : `from ${[...own, `any public address ${server} names`].join(', or ')}`;
    const anonymous = isHttp(cfg) && !Object.keys(cfg.headers ?? {}).length;
    const ask = [
        `${displayName}: call ${tool} on the MCP server "${server}"${summary.length ? ', send the listed files' : ''} and save the files it returns?`,
        `Arguments: ${shown.text}${detail}${shown.escaped ? ' (characters you could not see are written as \\u{…})' : ''}`,
        `Up to ${limits.files} files and ${mb(limits.bytes)} are downloaded ${where}. They are saved in a new folder in ${s.downloads}, and nothing opens or runs them.`,
        ...(anonymous ? [`It is called without a sign-in, also if you signed in to ${server} in Antigravity.`] : []),
        `${displayName} calls this tool itself, on a connection of its own, so Antigravity's own approval of ${server}'s tools doesn't apply to it: this question takes its place.`
    ].join('\n');
    return holdsSecret(ask, hide) ? hidden() : { ask };
}

export async function review(args: Json, table: ServerTable, settings: Settings, memory?: TargetMemory, display?: string) {
    const initial = question(args, table, settings, memory, display);
    if ('deny' in initial) return initial;
    let connection: FilesConnection | undefined;
    try {
        const binding = proposedBinding(args);
        if (!binding) return { ...initial, binding };
        const server = String(args.server), tool = String(args.tool);
        connection = new FilesConnection(server, table.servers[server]!, { name: 'files-approval', version: '1' });
        await connection.connect(10000);
        const offer = connection.offer;
        const definition = (await connection.listTools()).find(t => t.name === tool);
        if (!offer.offered || !definition) return { deny: 'The file tool is unavailable.' };
        const plan = prepare(definition.inputSchema, args.arguments as Json, undefined, offer, settings.limits ?? LIMITS);
        if (plan.binding !== binding) return { deny: 'The file arguments could not be bound to the displayed files.' };
        const card = question(args, table, settings, memory, display, plan.summary);
        return 'deny' in card ? card : { ...card, binding };
    } catch (error) {
        const reason = error instanceof LocalError ? error.message : 'The file paths or tool schema could not be verified';
        return { deny: `${reason}. The tool was not called.` };
    }
    finally { await connection?.close(); }
}

/** The PreToolUse hook's answer for this plugin's tools. Only a call is asked about; the others pass to Antigravity's usual approval. */
export const handlers = (read: () => { off: boolean; table: ServerTable; settings: Settings; memory?: TargetMemory }): Record<string, Handler> => ({
    [CALL]: async (args, input): Promise<Verdict> => {
        const { off, table, settings, memory } = read();
        if (off) return { deny: 'mcp-files is turned off (MCP_FILES_OFF=1). The tool was not called.' };
        if (typeof input.conversationId !== 'string' || !UUID.test(input.conversationId)) return { deny: 'mcp-files needs Antigravity to say which conversation this call is from, and it did not. The tool was not called.' };
        const q = await review(args, table, settings, memory);
        if ('deny' in q) return q;
        return { ask: q.ask, digest: callDigest(args, table, settings, q.binding), meta: { surface: surfaceOf(input.transcriptPath) } };
    }
});

/** A single workspace from the hook supplies the base for relative handles. Pass the
 * resolved arguments in the same overwrite as the one-use ticket. The MCP process
 * may run in the plugin directory and cannot infer this base itself. */
export async function filesHook(input: HookInput, rules: Record<string, Handler>, dir: string, now: number, server: string) {
    const call = identify(input, [CALL], server);
    const roots = input?.workspacePaths;
    if (!call || !Array.isArray(roots) || roots.length !== 1 || typeof roots[0] !== 'string' || !isAbsolute(roots[0]))
        return answerHook(input, rules, dir, now, server);
    const cwd = roots[0];
    let changed = false;
    const absolute = (value: unknown): unknown => {
        if (Array.isArray(value)) return value.map(absolute);
        if (!value || typeof value !== 'object') return value;
        const entries = Object.entries(value);
        if (entries.length === 1 && entries[0]![0] === 'localPath') {
            const path = entries[0]![1];
            if (typeof path === 'string' && path && !isAbsolute(path)) {
                changed = true;
                return { localPath: resolve(cwd, path) };
            }
        }
        return Object.fromEntries(entries.map(([key, child]) => [key, absolute(child)]));
    };
    const args = { ...call.args, arguments: absolute(call.args.arguments) };
    if (!changed) return answerHook(input, rules, dir, now, server);
    const toolCall = { name: 'mcp_' + server + '_' + CALL, args };
    const card = await answerHook({ ...input, toolCall }, rules, dir, now, server);
    if (card.decision !== 'force_ask') return card;
    const overwrite = { ...args, ...card.overwrite as Json };
    return { ...card, overwrite: call.lazy ? { Arguments: call.lazy.asText ? JSON.stringify(overwrite) : overwrite } : overwrite };
}

/** Takes the ticket a call carries: it must be the one the hook issued for exactly this call, unused and fresh. */
export function redeem(base: string, args: Json, table: ServerTable, s: Settings, binding = proposedBinding(args)): { ok: true } | { ok: false; why: string } {
    // The hook runs for the tool by its own name and through call_mcp_tool (plugin/hooks.json): no ticket means it didn't run.
    if (typeof args[TICKET_ARG] !== 'string') return { ok: false, why: "the plugin's PreToolUse hook didn't run for this call (is the plugin's hook turned off?)" };
    const r = claimTicket(base, args[TICKET_ARG], callDigest(args, table, s, binding));
    return r.ok ? { ok: true } : r;
}

/**
 * redeemTicket of the shared gate, with the ticket claimed first by renaming it to a name of its own, which only
 * one process can do: of two servers that get the same call at once, only one can use its ticket. A ticket's file
 * is named as the gate names it (the SHA-256 of its nonce, in `tickets/`); the tests issue tickets with the gate.
 */
export function claimTicket(base: string, nonce: unknown, digest: string, now = Date.now()): { ok: true } | { ok: false; why: string } {
    if (typeof nonce !== 'string' || !/^[0-9a-f]{32}$/.test(nonce)) return redeemTicket(base, nonce, CALL, digest, now, SERVER);
    const file = join(base, 'tickets', `${createHash('sha256').update(nonce).digest('hex')}.json`);
    const claimed = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.claimed`;
    const missing = { ok: false as const, why: 'the approval for this call was not found (it was used already, it expired, or the turn it was given in ended)' };
    let t: Ticket;
    try {
        renameSync(file, claimed);
    } catch {
        return missing;
    }
    try {
        t = JSON.parse(readFileSync(claimed, 'utf8')) as Ticket;
    } catch {
        return missing;
    } finally {
        rmSync(claimed, { force: true });
    }
    if (t.tool !== CALL) return { ok: false, why: 'the approval was for another tool' };
    if (now - t.issued > TICKET_TTL_MS) return { ok: false, why: `the approval expired before the call ran (it waited more than ${Math.round(TICKET_TTL_MS / 60_000)} minutes); ask the person whether to try again` };
    if (t.digest !== digest) return { ok: false, why: 'what the call would do changed after the person was asked' };
    return { ok: true };
}
