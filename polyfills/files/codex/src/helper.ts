#!/usr/bin/env node
// mcp-files for Codex: the plugin's MCP server. Codex starts this (plugin/.mcp.json) for each session,
// over stdio. What it does is in ../../core/src/app.ts.

import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { codexHome } from '../../../tasks/codex/src/codex-config.ts';
import { secrets } from '../../../tasks/core/src/untrusted.ts';
import { FilesApp, PLUGIN } from '../../core/src/app.ts';
import { keepSecret, openLog, settings } from '../../core/src/settings.ts';
import { codexServers } from './codex-servers.ts';
import { refreshPluginServers } from './plugin-inventory.ts';
import { serve } from './mcp-server.ts';
import { VERSION } from './version.ts';

const env = process.env;
const off = env.MCP_FILES_OFF === '1';
const base = join(codexHome(env), PLUGIN);
const log = openLog(base);
process.on('unhandledRejection', (e) => log(`unexpected failure (${e instanceof Error ? e.message : String(e)})`));
log(`${PLUGIN} ${VERSION} for Codex started${off ? ' (MCP_FILES_OFF=1: doing nothing)' : ''}`);

const given = settings(env, base, log);
const sources = (httpRows: unknown[]) => codexServers(env, log, { httpRows });
const table = off ? { servers: {}, skipped: {} } : sources([]);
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

if (!off && !env.MCP_FILES_CONFIG && !Object.hasOwn(table.skipped, '(all servers)')) {
    // FilesApp caches connections by name. Never assign an open connection (or its
    // pending permission) to a different launcher, credential set or tool policy.
    const original = new Map(Object.entries(table.servers));
    void refreshPluginServers(codexHome(env), env, rows => {
        if (!app.active) return;
        const next = sources(rows);
        for (const [name, config] of Object.entries(next.servers)) {
            if (!original.has(name)) original.set(name, config);
            else if (!isDeepStrictEqual(config, original.get(name))) {
                delete next.servers[name];
                next.skipped[name] = 'its configuration changed during discovery. A new session will check the new configuration';
            }
        }
        keepSecret(next, given.downloads);
        Object.assign(table, next);
    }).catch(() => {});
}

const closed = serve({
    name: PLUGIN,
    title: 'MCP Files (experimental polyfill)',
    version: VERSION,
    instructions: () => app.instructions(),
    tools: () => app.tools(),
    onDeclared: (caps, where) => app.declared(caps, where),
    scrub: (t) => secrets.scrub(t),
    call: (name, args, ctx) => app.call(name, args, { ...ctx, serverAllowed: server => Object.hasOwn(table.servers, server) }),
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
