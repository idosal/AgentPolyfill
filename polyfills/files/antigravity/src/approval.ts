// The question before a call, as Antigravity shows it, and the ticket that carries its answer to the plugin's
// server. Antigravity's MCP client answers every form request with "cancel", so the question goes through the
// plugin's PreToolUse hook instead (`force_ask`: Antigravity's own approval card, which ignores remembered
// permissions), with a one-use ticket for exactly the call it shows (../../../server-cards/antigravity/src/gate.ts).
// The server calls the tool only with that ticket, and only if nothing the question showed has changed.

import { literalLine } from '../../core/src/markup.ts';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { answerHook, identify, digestOf, ownArgs, redeemTicket, surfaceOf, TICKET_ARG, TICKET_TTL_MS, type Handler, type HookInput, type Ticket, type Verdict } from '../../../server-cards/antigravity/src/gate.ts';
import { LocalError, secrets } from '../../../tasks/core/src/untrusted.ts';
import { isHttp, toolAllowed, type ServerTable } from '../../../tasks/core/src/upstream.ts';
import type { AppOptions } from '../../core/src/app.ts';
import { FilesConnection } from '../../core/src/connection.ts';
import { prepare, type Prepared } from '../../core/src/upload.ts';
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

/** `childEnv` and `connectTimeoutMs` say how a server is reached, as the call itself does. A ticket isn't for them. */
export type Settings = Pick<AppOptions, 'downloads' | 'allowed' | 'limits' | 'childEnv' | 'connectTimeoutMs'>;
/** Antigravity stops the hook after 30 seconds (plugin/hooks.json), which leaves the call without a question. */
const HOOK_CONNECT_MS = 20_000;

/** The settings as plain values, the same each time they are the same: what is compared, and what a ticket is for. */
export const settingsKey = (s: Settings) => ({ downloads: s.downloads, allowed: s.allowed ? [...s.allowed].sort() : null, limits: s.limits ?? LIMITS });

export const FILE_BINDING = 'agentpolyfill_files_binding';
export const fileBinding = (args: Json) => typeof args[FILE_BINDING] === 'string' ? args[FILE_BINDING] : '';

function mayContainHandle(value: unknown): boolean {
    return !!value && typeof value === 'object' && (Object.hasOwn(value, 'localPath') || Object.values(value).some(mayContainHandle));
}

export function workspace(input: HookInput) {
    const roots = input.workspacePaths;
    return Array.isArray(roots) && roots.length === 1 && typeof roots[0] === 'string' ? roots[0] : undefined;
}

/** What the ticket is for: the call, the server as it is configured (its tool lists included), and where and how much is saved. */
export function callDigest(args: Json, table: ServerTable, s: Settings, binding = ''): string {
    const own = ownArgs(args);
    const server = typeof own.server === 'string' ? own.server : '';
    return digestOf({ tool: CALL, args: own, server: Object.hasOwn(table.servers, server) ? table.servers[server] : null, ...settingsKey(s), binding });
}

// The card exposes two lines. Keep each line in its own literal span so markup
// cannot hide text or consume a line. Spell an embedded delimiter as a Unicode escape.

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
    if (literalLine(shown.text + detail).length > MAX_ARGS) return no(`The arguments are too long for Antigravity's approval card to show whole (${shown.text.length} characters as shown; at most ${MAX_ARGS}).`);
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
    ].map(literalLine).join('\n');
    return holdsSecret(ask, hide) ? hidden() : { ask };
}

export async function review(args: Json, table: ServerTable, settings: Settings, memory?: TargetMemory, display?: string, cwd?: string) {
    const initial = question(args, table, settings, memory, display);
    if ('deny' in initial) return initial;
    let connection: FilesConnection | undefined;
    try {
        if (!mayContainHandle(args.arguments)) return { ...initial, binding: '', args };
        const server = String(args.server), tool = String(args.tool);
        connection = new FilesConnection(server, table.servers[server]!, { name: 'files-approval', version: '1' }, settings.childEnv);
        await connection.connect(Math.min(settings.connectTimeoutMs ?? 10000, HOOK_CONNECT_MS));
        const offer = connection.offer;
        const definition = (await connection.listTools()).find(t => t.name === tool);
        if (!offer.offered || !definition) return { deny: 'The file tool is unavailable.' };
        const plan = prepare(definition.inputSchema, args.arguments as Json, cwd, offer, settings.limits ?? LIMITS);
        // Replace only the positions the publisher marked. Every other argument travels verbatim.
        const approved = structuredClone(args);
        for (const file of plan.files) {
            let handle = approved.arguments as Json;
            for (const key of file.at) handle = handle[key] as Json;
            handle.localPath = file.path;
        }
        if (plan.binding) approved[FILE_BINDING] = plan.binding;
        const card = question(approved, table, settings, memory, display, plan.summary);
        return 'deny' in card ? card : { ...card, binding: plan.binding, args: approved };
    } catch (error) {
        const reason = error instanceof LocalError ? error.message : 'The file paths or tool schema could not be verified';
        return { deny: `${reason}. The tool was not called.` };
    }
    finally { await connection?.close(); }
}

/** The PreToolUse hook's answer for this plugin's tools. Only a call is asked about; the others pass to Antigravity's usual approval. */
export const handlers = (read: () => { off: boolean; table: ServerTable; settings: Settings; memory?: TargetMemory }): Record<string, Handler> => ({
    [CALL]: async (args, input): Promise<Verdict & { args?: Json }> => {
        const { off, table, settings, memory } = read();
        if (off) return { deny: 'mcp-files is turned off (MCP_FILES_OFF=1). The tool was not called.' };
        if (typeof input.conversationId !== 'string' || !UUID.test(input.conversationId)) return { deny: 'mcp-files needs Antigravity to say which conversation this call is from, and it did not. The tool was not called.' };
        const q = await review(args, table, settings, memory, undefined, workspace(input));
        if ('deny' in q) return q;
        return { ask: q.ask, args: q.args, digest: callDigest(q.args, table, settings, q.binding), meta: { surface: surfaceOf(input.transcriptPath) } };
    }
});

/** A single workspace from the hook supplies the base for relative handles. Pass the
 * resolved arguments in the same overwrite as the one-use ticket. The MCP process
 * may run in the plugin directory and cannot infer this base itself. */
export async function filesHook(input: HookInput, rules: Record<string, Handler>, dir: string, now: number, server: string) {
    const call = identify(input, [CALL], server);
    if (!call || !rules[CALL]) return answerHook(input, rules, dir, now, server);
    let approved: Json | undefined;
    const card = await answerHook(input, { ...rules, [CALL]: async (args, event) => {
        // Only the hook sets this field, and the ticket authenticates its contents.
        if (Object.hasOwn(args, FILE_BINDING)) return { deny: 'Leave the file approval binding to the plugin.' };
        const verdict = await rules[CALL]!(args, event) as Verdict & {args?: Json};
        approved = verdict.args;
        return verdict;
    } }, dir, now, server);
    if (card.decision !== 'force_ask' || !approved) return card;
    const original = card.overwrite as Json;
    if (!call.lazy) return {...card, overwrite: {...approved, ...original}};
    const inner = (call.lazy.asText ? JSON.parse(String(original.Arguments)) : original.Arguments) as Json;
    const overwrite = {...approved, [TICKET_ARG]: inner[TICKET_ARG]};
    return {...card, overwrite: {Arguments: call.lazy.asText ? JSON.stringify(overwrite) : overwrite}};
}

/** Takes the ticket a call carries: it must be the one the hook issued for exactly this call, unused and fresh. */
export function redeem(base: string, args: Json, table: ServerTable, s: Settings, binding = ''): { ok: true } | { ok: false; why: string } {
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
