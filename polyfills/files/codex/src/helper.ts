#!/usr/bin/env node
// mcp-files for Codex: the plugin's MCP server. Codex starts this (plugin/.mcp.json) for each session,
// over stdio. What it does is in ../../core/src/app.ts.

import { join } from 'node:path';
import { codexHome } from '../../../tasks/codex/src/codex-config.ts';
import { secrets } from '../../../tasks/core/src/untrusted.ts';
import { FilesApp, PLUGIN } from '../../core/src/app.ts';
import { keepSecret, openLog, settings } from '../../core/src/settings.ts';
import { codexServers } from './codex-servers.ts';
import { serve } from './mcp-server.ts';
import { VERSION } from './version.ts';

const env = process.env;
const off = env.MCP_FILES_OFF === '1';
const base = join(codexHome(env), PLUGIN);
const log = openLog(base);
process.on('unhandledRejection', (e) => log(`unexpected failure (${e instanceof Error ? e.message : String(e)})`));
log(`${PLUGIN} ${VERSION} for Codex started${off ? ' (MCP_FILES_OFF=1: doing nothing)' : ''}`);

const given = settings(env, base, log);
const table = off ? { servers: {}, skipped: {} } : codexServers(env, log);
keepSecret(table, given.downloads);
const app = new FilesApp({
    ...given,
    table,
    host: 'Codex',
    clientInfo: { name: `${PLUGIN}-codex`, version: VERSION },
    ownCheck: (server) => `Codex's own approval for ${server}'s tools doesn't apply to it: this question takes its place.`,
    off,
    log,
    scrub: (t) => secrets.scrub(t)
});

const closed = serve({
    name: PLUGIN,
    title: 'MCP Files (experimental polyfill)',
    version: VERSION,
    instructions: () => app.instructions(),
    tools: () => app.tools(),
    onDeclared: (caps, where) => app.declared(caps, where),
    scrub: (t) => secrets.scrub(t),
    call: (name, args, ctx) => app.call(name, args, ctx),
    input: process.stdin,
    output: process.stdout,
    log
});

let stopping = false;
async function stop(): Promise<void> {
    if (stopping) return;
    stopping = true;
    // A headers helper that hangs is stopped after 10 seconds, by the code that ran it.
    setTimeout(() => process.exit(0), 12000).unref();
    await app.stop().catch(() => {});
    log('stopped');
    process.exit(0);
}
void closed.then(stop);
for (const signal of ['SIGTERM', 'SIGHUP', 'SIGINT'] as const) process.on(signal, () => void stop());
