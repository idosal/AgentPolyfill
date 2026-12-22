import { homedir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { validPlugins } from './plugin-servers.ts';
import { pluginListFailure } from './diagnostics.ts';
import { terminalOpen } from './choice.ts';
import type { BundleSession } from './types.ts';

export const THREAD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Copilot's home: COPILOT_HOME, else ~/.copilot. */
export function copilotHome(env: NodeJS.ProcessEnv = process.env): string {
    return env.COPILOT_HOME?.trim() || join(env.HOME || homedir(), '.copilot');
}

// Plain MCP children receive the parent session under COPILOT_AGENT_SESSION_ID.
export function serverTerminalOpen(home: string) {
    const id = process.env.COPILOT_AGENT_SESSION_ID;
    return !!id && THREAD_ID.test(id) && terminalOpen(home, id);
}

/**
 * Whether a `user.message` is the person's own: no source, or "user", and from the root agent.
 * Every other source is something else writing to the session: an automation, a skill or a sub-agent.
 */
export function isThePersons(data: { source?: unknown; agentId?: unknown } | undefined, agentId?: unknown): boolean {
    if (!data || agentId !== undefined || data.agentId !== undefined) return false;
    return data.source === undefined || data.source === null || data.source === 'user';
}

export async function startupRows(session: BundleSession) {
    for (let attempt = 1; ; attempt++) {
        let rows;
        try { rows = (await session.rpc?.plugins?.list?.())?.plugins; }
        catch {
            if (attempt === 3) throw pluginListFailure();
            await delay(50 * attempt);
            continue;
        }
        if (!validPlugins(rows)) throw pluginListFailure();
        return rows;
    }
}

/** Claude Code starts the servers in a list it shares with Copilot. Only Copilot sets COPILOT_PLUGIN_ROOT for them. */
export const startedByClaudeCode = (env = process.env) => Boolean(env.CLAUDE_PLUGIN_DATA && !env.COPILOT_PLUGIN_ROOT);
