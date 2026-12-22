// The elected copy passes the members' current declarations over the private helper pipe.
import { partialStatus } from '../../core/src/discovery.ts';
import { waitForDiscovery } from '../../../events/core/src/bundle/discovery.ts';
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Bridge, RpcError } from '../../../../tools/hermes/shared/bridge.ts';
import { App } from '../../codex/src/app.ts';
import { previewText, questionText } from '../../codex/src/format.ts';
import { Store } from '../../codex/src/store.ts';
import { MAX_STUBS, renderStub } from '../../codex/src/stubs.ts';
import { declarationOf, manifestHash, rootOf } from '../../core/src/skills.ts';
import { fingerprintOf } from '../../core/src/wire.ts';
import { describeError } from '../../core/src/untrusted.ts';
import { Bundle, type Member } from './bundle.ts';
import { promptSafe } from './stubs.ts';
import { VERSION } from './version.ts';
import { SIGN_IN, statusText } from './words.ts';

type Json = Record<string, unknown>;
let app: App;
let bundle: Bundle;
let store: Store;
let root: string;
let command: string;
let active = true;
const prepared = new Map<string, { hash?: string; dynamic?: boolean }>();
const loaded = new Map<string, {label: string; uri: string}[]>();

// Python allocates this helper a fresh private directory and retires it after the process
// exits. Another gateway or a later election never writes here, even during shutdown.
const written = new Map<string, string>();

function listing() {
    const offered = app.offered.filter(l => !l.declined && rootOf(l.entry.uri)).slice(0, MAX_STUBS);
    const paths = new Set<string>();
    const stubs = offered.map(l => {
        const stub = bundle.stub(l);
        const path = join(root, stub.name, 'SKILL.md');
        const description = promptSafe(l.entry.frontmatter.description, 900);
        const safe = { ...l, entry: { ...l.entry, frontmatter: { ...l.entry.frontmatter, description } } };
        const text = renderStub(safe, stub.name, bundle.identity);
        if (written.get(path) !== text) {
            mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
            writeFileSync(path + '.tmp', text, { mode: 0o600 });
            renameSync(path + '.tmp', path);
            written.set(path, text);
        }
        paths.add(path);
        return { ...stub, server: l.label, uri: l.entry.uri, path,
            description: `[MCP server ${JSON.stringify(l.label)}] ${promptSafe(description, 300)}` };
    });
    for (const path of written.keys()) {
        if (!paths.has(path)) {
            rmSync(dirname(path), { recursive: true, force: true });
            written.delete(path);
        }
    }
    return stubs;
}

function catalogText(server: string, session: string, registered: Set<string>): string {
    const skills = app.offered.filter(l => !server || l.label === server);
    const names = new Map(skills.map(l => [l, bundle.stub(l).qualified] as const).filter(([, name]) => registered.has(name)));
    const text = statusText({ skills, names, loaded: loaded.get(session) ?? [], refused: app.catalog.refused(server || undefined),
        servers: [...app.conns].filter(([s]) => !server || s === server).map(([name, c]) => {
            const dec = declarationOf(c);
            return {name, skills: skills.filter(l => l.label === name).length, disabled: 0, directoryRead: dec.declared && dec.directoryRead, listFailed: app.listFailed.get(name)};
        }), unavailable: app.unavailable.filter(s => !server || s.name === server), without: server ? [] : app.without,
        skipped: server ? [] : app.skipped, omitted: server ? 0 : Math.max(0, skills.filter(l => !l.declined).length - MAX_STUBS)
    }, bundle.identity).replaceAll("Codex's skill list", "Hermes's skill list");
    return text;
}

async function handle(method: string, p: Json) {
    if (method === 'initialize') {
        if (app) throw new RpcError(-32600, 'already initialized');
        bundle = new Bundle(String(p.leader), p.members as Member[]);
        root = String(p.stubRoot);
        command = String(p.command);
        store = new Store(String(p.state), Date.now, bundle.identity);
        app = new App({ table: bundle.merged.table, store, client: { name: bundle.identity.clientName, version: VERSION },
            signInNote: SIGN_IN, connectTimeoutMs: Number(process.env.MCP_SKILLS_CONNECT_TIMEOUT_MS ?? 10_000) });
        void app.start().catch(() => { active = false; });
        return {sources: Object.fromEntries(Object.keys(bundle.merged.table.servers).map(n => [n, bundle.merged.sourceOf(n)]))};
    }
    if (!app || !active) throw new RpcError(-32002, 'The Skills helper is inactive.');
    if (method === 'shutdown') { setImmediate(() => void stop()); return {}; }
    if (method === 'stubs') {
        await waitForDiscovery(app.settled);
        return { stubs: listing() };
    }
    const args = (p.arguments ?? p) as Json;
    const server = String(args.server ?? ''), uri = String(args.uri ?? ''), session = String(p.session ?? '');
    if (method === 'catalog') {
        await app.refresh(server || undefined);
        return partialStatus(catalogText(server, session, new Set(p.registered as string[])), app.progress(server || undefined));
    }
    const key = JSON.stringify([session, server, uri]);
    if (method === 'prepare_load' || method === 'preview') {
        try { await app.ready(server); }
        catch { return { refuse: 'This server is unavailable.' }; }
        const source = bundle.merged.sourceOf(server);
        const conn = app.conns.get(server);
        if (!conn || !source) return { refuse: 'This server is unavailable.' };
        const { entry, declined } = await app.catalog.entry(server, uri);
        if (declined) return { refuse: declined };
        if (method === 'preview') {
            const read = await app.catalog.preview(server, uri);
            return {text: previewText({server, entry: read.entry, body: read.body, isVerified: read.isVerified})
                .replace(/\n\nLoad [^\n]*\?$/, '\n\nAsk to load this skill in the conversation. Hermes asks for approval first.')};
        }
        const hash = await manifestHash(entry);
        const files = entry.resources === 'dynamic' ? [] : entry.resources;
        const outer = app.catalog.listed(server).find(l => rootOf(entry.uri)?.startsWith(rootOf(l.entry.uri) + '/'));
        const message = questionText({server, entry, files: files.length, bytes: files.reduce((sum, f) => sum + f.size, 0),
            nestedIn: outer?.entry.frontmatter.name, changed: store.changedSince({server, fingerprint: fingerprintOf(conn.cfg), uri: entry.uri, hash})})
            .replace('your usual Codex approvals', 'your usual Hermes approvals');
        const digest = createHash('sha256').update(JSON.stringify([source, fingerprintOf(conn.cfg), entry.uri,
            hash ?? randomBytes(16).toString('hex')])).digest('hex');
        prepared.set(key, hash ? {hash} : {dynamic: true});
        if (prepared.size > 1024) prepared.delete(prepared.keys().next().value!);
        return {uri: entry.uri, ...bundle.stub({label: server, entry}),
            message: `${source.owner}: ${message}\n\nTo read it first, deny this and type /${command} show ${server} ${entry.uri}`,
            rule_key: bundle.owners.get(source.owner)!.prefix + 'load:' + digest };
    }
    if (method !== 'call') throw new RpcError(-32601, 'Unknown Skills operation.');
    const name = String(p.name);
    const expect = prepared.get(key);
    if (name === 'load_skill') {
        prepared.delete(key);
        if (!session || !expect) return { isError: true, text: 'Hermes must ask before this skill loads.' };
    }
    const result = await app.call(bundle.prefix + name, args, {thread: session, expect,
        ask: async () => name === 'load_skill' && expect ? {decision: 'load'} : {unavailable: 'Hermes must ask first'}});
    if (result.isError) return result;
    if (name === 'load_skill') {
        const recent = loaded.get(session) ?? [];
        loaded.set(session, [...recent.slice(-255), {label: server, uri}]);
        if (loaded.size > 256) loaded.delete(loaded.keys().next().value!);
    }
    if (name !== 'list_skills') return result;
    return { stubs: listing() };
}

async function stop() {
    if (!active) return;
    active = false;
    if (root) rmSync(root, { recursive: true, force: true });
    await app?.stop();
    process.exit(0);
}
const bridge = new Bridge(async (method, params) => {
    try { return await handle(method, params); }
    catch (error) { throw new RpcError(-32000, describeError(error)); }
}, process.stdin, process.stdout);
bridge.onClose = () => void stop();
process.on('SIGTERM', () => void stop());
process.on('SIGINT', () => void stop());
