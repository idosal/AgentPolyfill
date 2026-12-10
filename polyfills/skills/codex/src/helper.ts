#!/usr/bin/env node
// mcp-skills for Codex: the plugin's MCP server (mod/dist/helper.js, bundled from here).
//
// Codex starts it with a session, or, on an app-server daemon that kept its tool list
// from an earlier session, at the first call of one of its tools (list_skills, for one).
// It answers Codex at once, and meanwhile looks at the servers in the user's Codex
// config, lists the skills of those that declare the MCP Skills extension, and writes a
// short SKILL.md for each into a folder of its own in ~/.agents/skills, so that Codex
// lists them with its other skills from the next turn on, in this session and later
// ones (stubs.ts). Loading one goes through the load_skill tool, which asks the person
// first.
//
// On disk: the stubs (~/.agents/skills/mcp-skills-served), and the plugin's store
// (store.ts) in $CODEX_HOME/mcp-skills. No skill content, no tokens.

import * as oauthClient from '../../core/src/oauth-client.ts';
import { appendFileSync, chmodSync, existsSync, mkdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describeError, oneLine, secrets } from '../../core/src/untrusted.ts';
import { publisherSessions } from '../../../events/codex/src/publisher-login.ts';
import { App } from './app.ts';
import { codexHomeOf, readCodexConfig, readSkillRules } from './config.ts';
import { declaresSkills, serve } from './mcp.ts';
import { codexCommand, refreshPluginServers } from './plugin-inventory.ts';
import { supportsListChanged } from '../../../events/codex/src/bundle-kit/account.ts';
import { Store } from './store.ts';
import { removeOldStubs, stubRootOf } from './stubs.ts';
import { VERSION } from './version.ts';

const env = process.env;
// The bundle is <plugin>/dist/helper.js: the plugin's folder is the one above it.
const pluginRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const codexHome = codexHomeOf(env, pluginRoot);
const store = env.MCP_SKILLS_STATE ? new Store(resolve(env.MCP_SKILLS_STATE)) : Store.inHome(codexHome);

const logFile = join(store.dir, store.identity.logFile);
try {
    if (existsSync(logFile) && statSync(logFile).size > 2 * 1024 * 1024) renameSync(logFile, `${logFile}.1`);
    if (!existsSync(logFile)) writeFileSync(logFile, '', { mode: 0o600 });
    chmodSync(logFile, 0o600);
} catch {
    // logging is best effort
}
const log = (s: string) => {
    try {
        appendFileSync(logFile, `${new Date().toISOString()} [${process.pid}] ${oneLine(secrets.scrub(s), 600)}\n`);
    } catch {
        // no log
    }
};
process.on('unhandledRejection', (e) => log(`unexpected failure (${describeError(e)})`));
process.on('uncaughtException', (e) => log(`unexpected failure (${describeError(e)})`));

const settings = store.settings();
const discoverPlugins = !settings.off && settings.plugins !== false;
const sources = (httpRows: unknown[]) => readCodexConfig(codexHome, env, { httpRows, only: settings.servers, skip: settings.skip, plugins: discoverPlugins });
const config = sources([]);
// The home folder as Codex finds it for ~/.agents/skills: HOME, or on Windows the user's profile.
const home = (process.platform === 'win32' ? env.USERPROFILE : env.HOME) || homedir();
const stubRoot = env.MCP_SKILLS_STUBS ? resolve(env.MCP_SKILLS_STUBS) : stubRootOf(home, store.identity);
// Up to 0.1.4 the stubs were in the plugin's own folder, which Codex replaces on every marketplace update.
try {
    const old = removeOldStubs(pluginRoot);
    if (old) log(`removed ${old} folder(s) of stubs an earlier version left in the plugin's folder`);
} catch (e) {
    log(`the old stubs in the plugin's folder could not be removed (${describeError(e)})`);
}
const logins = publisherSessions(oauthClient, codexHome, config.table.servers, () => 'mcp-skills', v => secrets.add(v));
const app = new App({
    table: config.table,
    logins,
    store,
    stubRoot,
    skillRules: () => readSkillRules(config.file),
    log,
    connectTimeoutMs: Number(env.MCP_SKILLS_CONNECT_TIMEOUT_MS ?? 10_000)
});
log(`${store.identity.pluginName} ${VERSION}: ${Object.keys(config.table.servers).length} server(s) to look at in ${config.file}; stubs in ${stubRoot}`);

const { done, toolsChanged } = serve({
    app,
    dynamicLogin: discoverPlugins,
    input: process.stdin,
    output: process.stdout,
    log,
    onInitialize: (caps, info) => {
        log(`client ${oneLine(String(info.name ?? ''), 60)} ${oneLine(String(info.version ?? ''), 30)}`);
        if (declaresSkills(caps)) app.standDown('the client declares the MCP Skills extension itself');
    }
});

if (settings.off) app.standDown(`${store.identity.settingsFile} says off`);
else {
    void app.start();
    if (discoverPlugins && !Object.hasOwn(config.table.skipped, '(all servers)')) void refreshPluginServers(codexHome, env, async rows => {
        const fresh = sources(rows).table.servers;
        const extra = Object.fromEntries(Object.entries(fresh).filter(([name]) => !Object.hasOwn(config.table.servers, name)));
        if (!Object.keys(extra).length) return;
        const hadLogin = logins.size > 0;
        for (const [key, login] of publisherSessions(oauthClient, codexHome, extra, () => 'mcp-skills', v => secrets.add(v))) logins.set(key, login);
        const starting = app.addServers(extra);
        const cmd = codexCommand(env);
        if (!hadLogin && logins.size && cmd && await supportsListChanged(env, { command: cmd[0]!, args: cmd.slice(1) })) toolsChanged();
        await starting;
    }).catch(() => {});
}

void done.then(async () => {
    await app.stop().catch(() => {});
    process.exit(0);
});
process.on('SIGTERM', () => void app.stop().finally(() => process.exit(0)));
