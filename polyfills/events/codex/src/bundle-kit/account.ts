// The account catalog is a separate authority. Keep its answer in this helper only.
import { execFile } from 'node:child_process';
import { existsSync, lstatSync, realpathSync } from 'node:fs';
import { join } from 'node:path';

export const accountMarketplace = 'openai-curated-remote';
export type Command = { command: string; args: string[] };
type Account = { rows?: unknown[]; done: Promise<void> };
const accounts = new Map<string, Account>();

export function accountRows(home: string) { return accounts.get(home)?.rows; }

export function hasAccountCache(home: string): boolean {
    try { return !!lstatSync(join(home, 'plugins/cache', accountMarketplace), { throwIfNoEntry: false }); }
    catch { return true; }
}

function codex(bin: Command, args: string[], env: NodeJS.ProcessEnv, timeout: number): Promise<string | undefined> {
    return new Promise(resolve => {
        const child = execFile(bin.command, [...bin.args, ...args], { env, timeout, killSignal: 'SIGKILL',
            encoding: 'utf8', maxBuffer: 4 * 1024 * 1024, windowsHide: true }, (err, output) => {
            process.stdin.off('end', cancel);
            resolve(err ? undefined : output);
        });
        const cancel = () => child.kill('SIGKILL');
        process.stdin.once('end', cancel);
        child.stdin?.end();
    });
}

/** The list command can probe HTTP publishers for OAuth metadata. */
export async function readMcpRows(env: NodeJS.ProcessEnv, bin?: Command): Promise<unknown[]> {
    if (!bin) return [];
    const text = await codex(bin, ['mcp', 'list', '--json'], env, 5000);
    try { const rows = JSON.parse(text ?? 'null'); return Array.isArray(rows) ? rows : []; }
    catch { return []; }
}

/** A stdio launcher has no Codex OAuth session. Its effective configuration
 * and tool policy come from the named lookup, which does not probe publishers. */
export async function readStdioRows(names: Set<string>, env: NodeJS.ProcessEnv, bin?: Command): Promise<unknown[]> {
    const rows: unknown[] = [];
    if (!bin) return rows;
    const deadline = Date.now() + 5000;
    for (const name of names) {
        const left = deadline - Date.now();
        if (left <= 0) break;
        const result = await codex(bin, ['mcp', 'get', name, '--json'], env, left);
        try {
            const row = JSON.parse(result ?? 'null');
            if (row?.name === name && row.transport?.type === 'stdio') rows.push({ ...row, auth_status: 'unsupported' });
        } catch { /* No verified row for this name. */ }
    }
    return rows;
}

/** A timeout, malformed answer or refusal never confirms an account plugin. */
export function checkAccount(home: string, env: NodeJS.ProcessEnv, bin?: Command, includeUncached = false): Promise<void> | undefined {
    if (!bin || (!includeUncached && !hasAccountCache(home))) return;
    const existing = accounts.get(home);
    if (existing) return existing.done;
    const state: Account = { done: codex(bin, ['plugin', 'list', '--json', '--marketplace', accountMarketplace],
        { ...env, CODEX_HOME: home }, 180_000).then(output => {
        if (!output) return;
        try {
            const { installed } = JSON.parse(output);
            if (Array.isArray(installed) && installed.every(p => p && p.marketplaceName === accountMarketplace &&
                typeof p.name === 'string' && typeof p.enabled === 'boolean' && typeof p.installed === 'boolean')) state.rows = installed;
        } catch { /* Codex did not provide an installed inventory. */ }
    }) };
    accounts.set(home, state);
    return state.done;
}

/** Codex 0.172 only refreshes an established thread's tools with this feature enabled. */
export async function supportsListChanged(env: NodeJS.ProcessEnv, bin?: Command): Promise<boolean> {
    if (!bin) return false;
    const flags = await codex(bin, ['features', 'list'], env, 5000);
    return /^mcp_tool_list_changed\s+[^\n]*\s+true\s*$/m.test(flags ?? '');
}

/** Keep local discovery usable while Codex confirms account installs and HTTP sign-in state. */
export async function refreshRows(home: string, env: NodeJS.ProcessEnv, bin: Command | undefined,
    refresh: (rows: unknown[]) => void | Promise<void>) {
    if (!bin || !existsSync(home)) return;
    const root = realpathSync(home), runEnv = { ...env, CODEX_HOME: root };
    // Codex can materialize an installed publisher while the account lookup is
    // outstanding. The refresh still requires its verified local payload.
    const account = checkAccount(root, runEnv, bin, true);
    await refresh(existsSync(join(root, 'plugins/cache')) ? await readMcpRows(runEnv, bin) : []);
    if (account) {
        await account;
        const rows = accountRows(root);
        if (rows && (rows.length || hasAccountCache(root))) await refresh(await readMcpRows(runEnv, bin));
    }
}
