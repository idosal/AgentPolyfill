#!/usr/bin/env node
import { VERSION } from './version.ts';
import * as oauthClient from '../../core/src/oauth-client.ts';
import { createHash } from 'node:crypto';
import { existsSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loginTool, loginApproval } from '../../../events/codex/src/publisher-form.ts';
import { publisherSessions } from '../../../events/codex/src/publisher-login.ts';
import { secrets } from '../../core/src/untrusted.ts';
import { threadOf } from '../../../events/codex/src/meta.ts';
import { DEFAULT_IDENTITY } from '../../core/src/identity.ts';
import { App } from './app.ts';
import { Store } from './store.ts';
import { kit, memberTables } from './bundle-inventory.ts';
import { serveBundle, type BundleService } from './bundle-server.ts';
import { codexHomeOf, readSkillRules } from './config.ts';
import { declaresSkills, toolsFor } from './mcp.ts';
import { removeStubFolder, stubRootOf, syncStubs } from './stubs.ts';

const entry = realpathSync(fileURLToPath(import.meta.url));
const pluginRoot = resolve(dirname(entry), '../..');
// The installed copy is <home>/plugins/cache/<market>/<name>/<version>/lib/skills/helper.js.
const resolvedHome = codexHomeOf({ CODEX_HOME: process.env.CODEX_HOME, HOME: process.env.HOME }, pluginRoot);
const home = existsSync(resolvedHome) ? realpathSync(resolvedHome) : resolvedHome;
const env = { ...process.env, CODEX_HOME: home };
const userHome = (process.platform === 'win32' ? process.env.USERPROFILE : process.env.HOME) || homedir();
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
// Windows and threads sharing this copy share its skill folder. A different Codex home or
// marketplace has a different folder, including when two installations have the same plugin name.
const stubFolder = 'bundled-skills-' + digest(JSON.stringify([home, dirname(pluginRoot)]));
const stubRoot = stubRootOf(userHome, { stubFolder });
const writerKey = 'stub-folder/' + stubFolder;
// A process-wide listing claim is independent of a tool call's Codex thread.
const listingScope = '00000000-0000-4000-8000-000000000000';
const inactive: BundleService = { name: 'bundled-skills', tools: [], endAfterList: true, instructions: 'This Skills copy is inactive.',
    call: async () => ({ text: 'This Skills copy is inactive.', isError: true }), close() {} };

async function install(client: unknown, caps: Record<string, unknown>): Promise<BundleService> {
    if (client !== 'codex-mcp-client' || (!process.argv.includes('--bundled') && !kit.requiresBundle(entry))) return inactive;
    const plan = kit.bundlePlan(entry, home, env);
    const idle = !plan?.members.length || declaresSkills(caps);
    // Reuse the same claim store if a pending copy later gains permission to publish.
    let claims: InstanceType<typeof kit.ServiceClaims> | undefined;
    if ((idle || plan?.pending || plan?.follower) && existsSync(stubRoot)) {
        // A killed writer can leave its marked folder. A live writer keeps its claim.
        claims = new kit.ServiceClaims(home, plan?.owner.id ?? writerKey);
        const held = await claims.acquire(listingScope, [writerKey], false);
        removeStubFolder(stubRoot, held.has(writerKey));
    }
    // A verified publisher with no matching upstream can still receive a
    // second tools/list during Codex status refresh. Keep the transport alive.
    if (!plan || idle) return plan?.omitted ? { ...inactive, endAfterList: false, instructions: '' } : inactive;

    const activePlan = plan;
    const { owner } = activePlan;
    // Codex can keep an earlier tool list. A cached call to a follower can use only its own
    // publisher, after the elected helper has had time to claim it for that thread.
    const members = activePlan.follower ? [owner] : activePlan.members;
    const ids = members.map(member => member.id);
    const serviceClaims = () => claims ??= new kit.ServiceClaims(home, owner.id);
    const name = owner.name + '-skills';
    const identity = { ...DEFAULT_IDENTITY, pluginName: name, serverTitle: 'Skills from ' + owner.name,
        clientName: name, skillPrefix: name, stubFolder, serverDescription: 'A participating plugin server named by list_skills.' };
    const skills = toolsFor(identity);
    const tools = members.some(member => Object.values(member.servers).some(cfg => cfg && typeof cfg === 'object' && 'url' in cfg)) ? [...skills, loginTool] : skills;
    const permission = plan.pending && kit.pendingChoice(kit.choiceFile(home, owner.id), owner.name, entry,
        'Codex can then list skills from its servers and ask before loading one.');
    const apps = new Map<string, { app: App; started: Promise<void> }>();
    let closed = false;
    let writer = false;
    const notified = new Set<string>();

    let merged: ReturnType<typeof memberTables> | undefined;

    function appFor(held: Set<string>) {
        const allowed = members.filter(m => held.has(m.id));
        const key = JSON.stringify(allowed.map(m => m.id));
        const existing = apps.get(key);
        if (existing) return existing.app;
        const { table: all, sourceOf } = merged ??= memberTables(home, env, activePlan, members);
        // Present a repeated server name consistently even when another window holds a member.
        const allowedNames = new Set(allowed.map(member => member.name));
        const permitted = ([server]: [string, unknown]) => allowedNames.has(sourceOf(server)!.owner);
        const table = allowed.length === members.length ? all : {
            servers: Object.fromEntries(Object.entries(all.servers).filter(permitted)),
            skipped: Object.fromEntries(Object.entries(all.skipped).filter(permitted))
        };
        // Keep discovery and legacy records scoped to the exact group.
        const sources = Object.keys(table.servers).sort().map(server => [server, sourceOf(server)]);
        const stateFolder = 'group-' + digest(JSON.stringify([allowed.map(m => m.id).sort(), sources]));
        const stateHome = join(home, 'bundled-skills');
        const publisher = (server: string) => allowed.find(m => m.name === sourceOf(server)!.owner)!.id;
        const app = new App({ table, identity: { ...identity, stateFolder }, stateHome,
            approvalSource(server) {
                const store = Store.inHome(stateHome, { ...identity, stateFolder: 'publisher-' + digest(publisher(server)) });
                return { store, name: sourceOf(server)!.name };
            },
            logins: publisherSessions(oauthClient, home, table.servers, publisher, v => secrets.add(v)),
            stubRoot, canWriteStubs: () => writer && allowed.length === members.length,
            skillRules: () => readSkillRules(join(home, 'config.toml')),
            connectTimeoutMs: Number(process.env.MCP_SKILLS_CONNECT_TIMEOUT_MS ?? 10_000) });
        const started = app.start();
        apps.set(key, { app, started });
        return app;
    }

    async function publish() {
        if (writer || closed) return;
        const folderClaim = await serviceClaims().acquire(listingScope, [writerKey], false);
        if (!folderClaim.size || closed) return;
        const keys = ids.map(id => 'listing/' + id);
        const held = await serviceClaims().acquire(listingScope, keys, false);
        if (held.size !== keys.length || closed || writer) return;
        writer = true;
        const existing = apps.get(JSON.stringify(ids));
        if (!existing) { appFor(new Set(ids)); return; }
        // Another window that wrote the stubs has closed. Publish this window's current listing.
        void existing.started.then(() => {
            if (closed || !writer) return;
            const { app } = existing;
            const offered = app.offered;
            const listed = new Map([...app.conns.keys()].map(label => [label, offered.filter(s => s.label === label)]));
            syncStubs(stubRoot, { listed, keep: new Set([...app.skipped, ...app.unavailable.map(s => s.name)]) },
                { identity, canWrite: () => writer && !closed });
        }).catch(() => {});
    }

    const rows = () => activePlan.loadRows?.();
    if (!permission && !activePlan.follower) void Promise.resolve(rows()).then(() => publish()).catch(() => {});
    return {
        name, tools: activePlan.follower ? [] : tools, instructions: activePlan.follower ? '' : `Use ${name} to list and load skills from ${members.map(m => m.name).join(', ')}. Each new or changed skill needs approval.`,
        async call(tool, args, meta, askBundle, askSkill) {
            if (closed || !tools.some(t => t.name === tool)) return { text: 'Unknown Skills tool.', isError: true };
            const thread = threadOf(meta);
            if (!thread) return { text: 'Skills needs the Codex thread ID on this call.', isError: true };
            const held = await serviceClaims().acquire(thread, ids, Boolean(activePlan.follower || activePlan.wait));
            if (!held.size) return serviceClaims().elsewhere(thread, owner.id);
            let notice = '';
            if (permission) {
                const reason = await permission(meta, askBundle, text => { notice = text; });
                if (reason) return { text: reason, isError: true };
            }
            await rows();
            if (held.size === ids.length) await publish();
            if (closed) return { text: 'This Skills copy is closed.', isError: true };
            notice = [notice, kit.noticesFor(members.filter(m => held.has(m.id)), notified)].filter(Boolean).join('\n');
            return { ...await appFor(held).call(tool, args, { thread, ask: askSkill, approveLogin:loginApproval(meta, askBundle) }), notice };
        },
        async close() {
            closed = true;
            for (const { app } of apps.values()) app.standDown('the copy is closing');
            writer = false;
            await Promise.all([...apps.values()].map(async ({ app, started }) => {
                try { await started; } finally { await app.stop(); }
            }));
        }
    };
}

try {
    if (['--choice', '--reset-choice'].includes(process.argv[2] ?? '')) await kit.accountElection(entry, home, env);
    const answer = kit.handleChoiceCommand(entry, home, env, process.argv.slice(2));
    if (answer) console.log(answer);
    else {
        await kit.sweepClaims(home);
        await serveBundle(install, kit.bundleStreams(entry, home, env, VERSION));
    }
} catch (error) {
    console.error(error instanceof Error ? error.message : 'Skills could not start.');
    process.exitCode = 1;
}
