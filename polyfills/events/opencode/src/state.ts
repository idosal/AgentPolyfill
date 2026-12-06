import { homedir } from 'node:os';
import { join } from 'node:path';

export function stateDir(env: NodeJS.ProcessEnv = process.env): string {
    if (env.MCP_EVENTS_STATE) return env.MCP_EVENTS_STATE;
    const data = env.XDG_DATA_HOME || join(env.HOME || homedir(), '.local', 'share');
    return join(data, 'opencode', 'mcp-events');
}
