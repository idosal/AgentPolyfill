// mcp-skills for Pi: the extension.
//
// Pi loads this file into its own process. It registers the four tools; when a
// session starts it reaches the MCP servers Pi connects (pi-config.ts),
// lists the skills of those that declared the Skills extension, and hands Pi a
// folder of SKILL.md stubs on `resources_discover`, so Pi lists the served
// skills among its own. Loading one asks the person first (a Pi dialog). While a
// served skill is loaded, a read of another server's resource through Pi's
// `read_mcp_resource` is put to the person too, naming both servers.

import { appendFileSync, existsSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import { announceFull } from '../../../events/pi/src/bundle-kit/family.ts';
import { skillsFamily } from './skills-family.ts';
import { skillSurface } from './surface.ts';
import { oneLine, secrets } from '../../core/src/untrusted.ts';
import { App } from './app.ts';
import { agentDir, piRunsMcp, readPiServers } from './pi-config.ts';
import { Store } from './store.ts';
import { stubRootOf } from './stubs.ts';
import { PLUGIN, VERSION } from './version.ts';

export default async function mcpSkills(pi: ExtensionAPI): Promise<void> {
    const env = process.env;
    // There is no sound way yet to tell that Pi serves MCP skills itself, so this is how to stand it down.
    if (env.MCP_SKILLS_OFF === '1') return;
    const base = env.MCP_SKILLS_STATE || join(agentDir(env), 'mcp-skills');
    const store = new Store(base);
    if (store.settings().off) return;
    const { session } = announceFull<ExtensionContext>(pi, skillsFamily);
    if (session) {
        await session.stopped;
        if (session.shutdown.aborted) return;
    }
    const logFile = join(base, 'mcp-skills.log');
    const log = (s: string) => {
        try {
            if (existsSync(logFile) && statSync(logFile).size > 2 * 1024 * 1024) renameSync(logFile, logFile + '.1');
            appendFileSync(logFile, `${new Date().toISOString()} [${process.pid}] ${oneLine(secrets.scrub(s), 600)}\n`, { mode: 0o600 });
        } catch {
            // logging is best effort
        }
    };
    let app: App | undefined;
    let ui: ExtensionContext['ui'] | undefined;
    // Pi's own MCP support is off in this session (--no-mcp, the settings, or an extension that
    // replaces it): Pi reads no mcp.json and connects no server, and neither does this extension.
    let mcpOff = false;
    const MCP_OFF = "Pi's MCP support is off in this session (--no-mcp, `-builtin:mcp` in the settings, or an extension that replaces it), so mcp-skills reaches no MCP server, as Pi reaches none.";

    const start = (ctx: ExtensionContext): App => {
        const trusted = ctx.isProjectTrusted();
        const registered = pi.getMcpServers().map((s) => ({ name: s.name, config: s.config as unknown }));
        const table = readPiServers({ env, cwd: ctx.cwd, trusted, registered });
        log(`${PLUGIN} ${VERSION} for Pi started`);
        const a = new App({ table, store, stubRoot: stubRootOf(base), log, connectTimeoutMs: Number(env.MCP_SKILLS_CONNECT_TIMEOUT_MS ?? 10000) });
        a.onStubsChanged = () => ui?.notify('mcp-skills: your MCP servers serve new or changed skills. Run /reload to list them.', 'info');
        void a.start();
        return a;
    };

    const surface = skillSurface(pi, {
        app: () => app, stubRoot: stubRootOf(base),
        unavailable: () => mcpOff ? MCP_OFF : 'mcp-skills has not started in this session yet.',
    });
    for (const tool of surface.tools) pi.registerTool(tool);

    const startSession = (ctx: ExtensionContext) => {
        ui = ctx.ui;
        if (app || mcpOff) return;
        if (!piRunsMcp(pi.getCommands())) {
            mcpOff = true;
            log('Pi\'s MCP support is off in this session: standing down');
            return;
        }
        app = start(ctx);
    };
    pi.on('session_start', (_event, ctx) => startSession(ctx));
    if (session) startSession(session.context);

    pi.on('session_shutdown', async () => {
        const a = app;
        app = undefined;
        await a?.stop().catch(() => {});
    });
}
