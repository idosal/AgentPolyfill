import { readFileSync } from 'node:fs';
import { applyPluginSettings, museStateDir, SESSION_ID } from './muse.ts';
import { serverEnabled } from './muse-config.ts';
import { pendingMonitorQuestion } from './muse-confirm.ts';

function showQuestion() {
    const input = JSON.parse(readFileSync(0, 'utf8'));
    if (input.hook_event_name !== 'PostToolUse' || input.tool_name !== 'mcp__plugin_mcp_event_monitor_events__read_notice') return;
    if (typeof input.session_id !== 'string' || !SESSION_ID.test(input.session_id)) return;
    const env = process.env;
    const base = museStateDir(env);
    applyPluginSettings(env, base);
    if (env.MCP_EVENTS_OFF === '1' || !serverEnabled(env, env.MUSE_PLUGIN_ID || 'mcp-event-monitor', 'events')) return;
    const question = pendingMonitorQuestion(base, input.session_id.toLowerCase());
    if (question) process.stdout.write(JSON.stringify({
        systemMessage: question,
        hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: 'Ask the person the consent question from read_notice and show its exact approval phrase in your reply.' }
    }));
}
try { showQuestion(); } catch { /* The tool result still contains the question. */ }
