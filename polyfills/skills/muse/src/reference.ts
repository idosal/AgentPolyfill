import { createInterface } from 'node:readline';
import { createHash } from 'node:crypto';
import { findMuse, museManaged, projectOverrides, readMuseSettings, selectedServers, serverEnabled } from '../../../events/muse/src/muse-config.ts';
import type { UpstreamConfig } from '../../core/src/upstream.ts';
import { AsyncLocalStorage } from 'node:async_hooks';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Connection } from '../../core/src/wire.ts';
import { SkillsHost, declarationOf, keyOf, manifestHash, resolveRef, rootOf } from '../../core/src/skills.ts';
import { catalogHints } from '../../grok-bot/catalog-hints.ts';
import { grokCatalog, registrationDraft } from '../../grok-bot/catalog.ts';
import { secureSkillPublisher } from './publisher-url.ts';
import { launch, settings, schema, sourceUrl, stringField, text } from '../../../../tools/muse-grok/runtime.ts';
import type { Tool } from '../../../server-cards/codex/src/mcp.ts';
import type { Listed } from '../../core/src/skills.ts';
import { PendingPublicReads } from './public-read.ts';
import { readDecision } from './approval.ts';
import { reservePrompt, takeNative, turnChoice } from './activation.ts';
import { nativeCatalog, inlineReferences } from './routes.ts';
import { existsSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { nativeRoot, syncNativeList } from './native-list.ts';

const exec = promisify(execFile);
const remote = process.argv.includes('--http');
const ownerDialog = remote && process.argv.includes('--owner-approval');
if (ownerDialog && process.platform !== 'darwin') throw Error('--owner-approval requires a signed-in Mac desktop.');
const chatFlag = process.argv.includes('--grok-chat-approval');
// Over HTTP the reader is shared by every Bot on the account, so its publishers are named explicitly.
// Over stdio it is a Grok plugin's Command connector on the Bot's own computer: Hugging Face's public
// catalog is the default and `--config` can replace it. Muse sessions never pass this flag.
if (chatFlag && remote && !process.argv.includes('--config')) throw Error('Grok chat approval over HTTP requires an explicit public publisher configuration.');
if (chatFlag && !remote && process.env.MUSE_PLUGIN_DATA_DIR) throw Error('Grok chat approval is not for Muse sessions.');
let chatEnabled = chatFlag;
let chatLifetime = new AbortController();
const pendingPublic = new PendingPublicReads();
let asking = false;
async function approve(publisher: string, uri: string, bytes: number, references: number, reference?: string, signal?: AbortSignal, catalogOrigin?: string): Promise<boolean> {
    if (process.platform !== 'darwin' || asking || signal?.aborted) return false;
    asking = true;
    const script = 'on run argv\nset choice to display dialog (item 1 of argv) with title "Read publisher guidance" buttons {"Decline","Read once"} default button "Decline" cancel button "Decline" giving up after 45\nreturn button returned of choice\nend run';
    try {
        let message = 'Read ' + uri + ' from ' + publisher + ' (' + bytes + ' bytes)' + (remote ? ' for this request from the shared Grok connector?' : ' into this conversation?');
        if (reference) message += '\nAlso read this supporting file now: ' + reference;
        if (catalogOrigin) message += '\nPublisher discovery source: ' + catalogOrigin;
        if (!remote && references) message += '\nThis also allows this session to read its ' + references + ' verified supporting file(s) on demand.';
        const reply = await exec('/usr/bin/osascript', ['-e', script, message], { timeout: 50000, signal });
        return reply.stdout.trim() === 'Read once';
    } catch { return false; }
    finally { asking = false; }
}

// Each tool call owns its connection. A Muse session keeps the verified manifest across calls.
const activeWire = new AsyncLocalStorage<Connection>();
const approved = new Map<string, { host: SkillsHost; hash: string; publisherId: string; files: Set<string> }>();
const loading = new Set<string>();
function musePublishers() {
    const env = process.env;
    const overrides = projectOverrides(process.cwd());
    if (!overrides) return Object.create(null) as Record<string, UpstreamConfig>;
    const managed = museManaged(findMuse(env), env);
    const restricted = existsSync(join(env.MUSE_PLUGIN_DATA_DIR!, 'muse-servers.json'));
    return readMuseSettings(env, {
        managed, skip: overrides, sessionDirectory: process.cwd(), only: restricted ? selectedServers(env) : undefined, allUserServers: !restricted,
        isSelf: arg => arg === process.argv[1] || arg === '--native-catalog'
    }).servers;
}
function publisher(label: string, connections?: Record<string, UpstreamConfig>): { target: UpstreamConfig; display: string } {
    if (!named.includes(label)) {
        const url = owner ? owner.resource(label) : sourceUrl(cfg, label);
        return { target: { url }, display: url };
    }
    const target = (connections ?? musePublishers())[label];
    if (!target) throw Error('This Muse connection is no longer selected or available.');
    if ('url' in target) {
        return { target, display: target.url };
    }
    return { target, display: 'Muse connection ' + label };
}

class PublisherAuthorizationRequired extends Error {
    constructor() { super('This publisher requires authorization on the reader connection.'); }
}

async function withSource<T>(label: string, fn: (host: SkillsHost, display: string, publisherId: string, wire: Connection, signal?: AbortSignal) => Promise<T>, connections?: Record<string, UpstreamConfig>, caller?: AbortSignal, publicOnly = false) {
    const { target, display } = publisher(label, connections);
    const route = owner && 'url' in target ? target.url : undefined;
    const identity = route && owner!.identity(label);
    const publisherId = createHash('sha256').update(JSON.stringify([target, identity])).digest('hex');
    const routeSignal = route ? owner?.signal(label) : undefined;
    const pending = [caller, routeSignal, publicOnly ? chatLifetime.signal : undefined].filter((s): s is AbortSignal => Boolean(s));
    const signal = pending.length ? AbortSignal.any(pending) : undefined;
    const anonymousChat = chatFlag && !owner;
    const transport: typeof fetch = route && identity ? (input, init) => owner!.fetch(label, route, identity, input, init, publicOnly)
        : anonymousChat ? (input, init) => fetch(input, { ...init, redirect: 'error', credentials: 'omit' }) : fetch;
    const ownedFetch: typeof fetch | undefined = signal ? (input, init) => {
        const original = init?.signal ?? (input instanceof Request ? input.signal : undefined);
        return transport(input, { ...init, signal: original ? AbortSignal.any([signal, original]) : signal });
    } : route || anonymousChat ? transport : undefined;
    const wire = new Connection(label, target, { fetch: ownedFetch, client: { name: 'agentpolyfill-skill-reference', version: '0.2.0' } });
    try {
        try {
            await wire.connect(12000);
        } catch (error) {
            if (wire.needsSignIn) throw new PublisherAuthorizationRequired();
            throw error;
        }
        const host = new SkillsHost(name => name === label ? activeWire.getStore() : undefined, { cacheBytes: 0 });
        return await activeWire.run(wire, () => fn(host, display, publisherId, wire, signal));
    } finally { await wire.close(); }
}

if (process.argv.includes('--session-native-list') && !serverEnabled(process.env, 'mcp-skill-reference', 'skills')) process.exit(0);
if (!remote && process.argv.includes('--clear-native-list')) {
    syncNativeList(nativeRoot(), [], new Set(), () => saveRoutes([]));
    process.exit(0);
}

const native = !remote && Boolean(process.env.MUSE_PLUGIN_DATA_DIR);
const named = native && existsSync(join(process.env.MUSE_PLUGIN_DATA_DIR!, 'muse-servers.json'))
    ? selectedServers() : native ? Object.keys(musePublishers()) : [];
const cfg = settings({ sources: named.length || (!remote && process.env.MUSE_PLUGIN_DATA_DIR) ? {} : { huggingface: 'https://huggingface.co/mcp' } }, secureSkillPublisher);
type OwnerSession = { publicForChat(label: string): boolean; title(label: string): string | undefined; discoveredLabels(): Promise<string[]>; catalogOrigin(label: string): string | undefined; signal(label: string): AbortSignal | undefined; labels(): string[]; identity(label: string): string; resource(label: string): string; connectorKey: string; fetch(label: string, expected: string, identity: string, input: Parameters<typeof fetch>[0], init?: RequestInit, publicOnly?: boolean): Promise<Response>; close(): void };
let owner: OwnerSession | undefined;
if (process.argv.includes('--grok-owner-login')) {
    if (!ownerDialog || !process.argv.includes('--config')) throw Error('Owner login requires an explicit profile and owner approval.');
    // This optional Mac package is installed alongside the Grok reader in the checkout.
    const moduleUrl = new URL('../../../grok-bot/owner-login/registry.mjs', import.meta.url);
    const observer = process.argv.indexOf('--follow-grok');
    owner = await (await import(moduleUrl.href)).openOwnerRegistry(process.argv[process.argv.indexOf('--config')+1],
        observer === -1 ? undefined : process.argv[observer + 1]);
    if (!owner) throw Error('Could not open the owner login.');
    process.once('exit', owner.close);
    // Preserve exit cleanup when the owner stops the reader from the terminal or a supervisor.
    process.once('SIGTERM', () => process.exit(143));
    process.once('SIGINT', () => process.exit(130));
}
const sources = [...new Set([...Object.keys(cfg.sources), ...named])];
const source = owner ? { type: 'string', description: 'Exact publisher label from discover_skills.' } : { type: 'string', enum: sources };
function publicForChat(label: string) {
    if (!chatEnabled) return false;
    if (owner) return owner.publicForChat(label);
    return Object.hasOwn(cfg.sources, label) && !new URL(cfg.sources[label]!).search;
}
function saveRoutes(items: Listed[]) {
    const dir = process.env.MUSE_PLUGIN_DATA_DIR;
    if (!dir) return;
    const path = join(dir, 'guide-routes.json'), tmp = path + '.' + randomUUID();
    const routes = nativeCatalog(items);
    writeFileSync(tmp, JSON.stringify(routes), { flag: 'wx', mode: 0o600 });
    renameSync(tmp, path);
}
async function catalog(labels: string[], query?: string) {
    if (labels.some(label => !(owner?.labels() ?? sources).includes(label))) throw Error('Choose a configured source.');
    const connections = named.length ? musePublishers() : undefined;
    async function list(label: string) {
        try {
            const items = await withSource(label, async (host, _display, _id, wire) => {
                if (!declarationOf(wire).declared) return [];
                return (await host.list(label)).skills;
            }, connections);
            return { source: label, items: items.filter(s => !s.declined && s.entry.resources !== 'dynamic') };
        } catch (error) {
            const message = error instanceof PublisherAuthorizationRequired ? error.message : 'Publisher unavailable or not configured';
            return { source: label, error: message };
        }
    }
    const results = [];
    for (let i = 0; i < labels.length; i += 4) {
        results.push(...await Promise.all(labels.slice(i, i + 4).map(list)));
    }
    if (native && labels.length === sources.length) {
        const updated = new Set(results.filter(r => r.items).map(r => r.source));
        try {
            const listed = results.flatMap(r => r.items ?? []);
            syncNativeList(nativeRoot(), listed, new Set(sources.filter(s => !updated.has(s) && !named.includes(s))), () => saveRoutes(listed));
        } catch (error) {
            if (process.argv.includes('--refresh-native-list') || process.argv.includes('--session-native-list')) throw error;
            process.stderr.write('Could not update the native Muse skill list. Publisher discovery is still available.\n');
        }
    }
    const terms = [...new Set(query?.toLowerCase().match(/[a-z0-9]+/g) ?? [])];
    return results.map(r => {
        if (!r.items) return { source: r.source, error: r.error, skills: undefined };
        const ranked = r.items.map(({ entry }) => {
            const name = entry.frontmatter.name.toLowerCase();
            const description = entry.frontmatter.description.toLowerCase();
            const score = terms.reduce((sum, term) => sum + (name.includes(term) ? 8 : description.includes(term) ? 1 : 0), 0);
            return { entry, score };
        });
        const found = terms.length ? ranked.filter(s => s.score > 0).sort((a, b) => b.score - a.score).slice(0, 5) : ranked;
        return { source: r.source, ...(publicForChat(r.source) && { prepare: 'prepare_public_skill_read', approval: 'Grok asks before read_public_skill runs. Prepare and request the read directly, without a separate chat question.' }), skills: found.map(({ entry }) => ({
            name: entry.frontmatter.name, uri: entry.uri, description: entry.frontmatter.description.slice(0, 240), references: inlineReferences(entry)
        })) };
    });
}

async function openGuide(label: string, uri: string, reference?: string, requireClick = false, caller?: AbortSignal,
    publicRead?: 'prepare' | ReturnType<PendingPublicReads['take']>) {
    if (publicRead && !publicForChat(label)) throw Error('This publisher is unavailable for in-chat reads.');
    if (!publicRead && (publicForChat(label) || (chatFlag && !owner))) return { isError: true, text: 'Use prepare_public_skill_read and then read_public_skill. No file was read.' };
    const key = keyOf(label, uri);
    if (loading.has(key)) throw Error('A read of this guide is already in progress.');
    loading.add(key);
    approved.delete(key);
    try {
        return await withSource(label, async (host, display, publisherId, _wire, signal) => {
            const { skills } = await host.list(label);
            const item = skills.find(s => s.entry.uri === uri && !s.declined);
            if (!item || item.entry.resources === 'dynamic') throw Error('Choose a fingerprinted skill URI from the catalog.');
            const root = item.entry.resources.find(r => r.uri === uri);
            const hash = await manifestHash(item.entry);
            if (!root || !hash) throw Error('No fingerprinted root file.');
            const files = item.entry.resources.filter(r => r.uri !== uri).map(r => r.uri);
            let fileUri = reference && resolveRef(uri, reference);
            if (fileUri && (!files.includes(fileUri) || !inlineReferences(item.entry).includes(reference!))) throw Error('Choose a listed text reference.');
            const nested = skills.some(s => s.entry.uri !== uri && uri.startsWith(rootOf(s.entry.uri) + '/'));
            if (publicRead) {
                if (!publicForChat(label) || nested) throw Error('Only a current public top-level guide can be read in chat.');
                if (publicRead === 'prepare') {
                    return text({ next: 'Call read_public_skill now with the arguments below. Grok will show its permission card. Do not ask another confirmation question.', read_public_skill: pendingPublic.prepare({
                        source: label, publisher: display, uri, reference, manifest: hash, identity: publisherId
                    }) });
                }
                if (display !== publicRead.publisher || hash !== publicRead.manifest || publisherId !== publicRead.identity)
                    throw Error('The publisher or guide changed. Prepare a fresh guide read.');
            } else {
                if (remote && reference && !ownerDialog) return {isError:true,text:'Reading a supporting file requires owner approval on the connector Mac.'};
                const decision = readDecision({ remote, nested, ownerDialog, askBeforeReading: cfg.askBeforeReading });
                if (decision === 'decline') {
                    const reason = nested ? 'Nested reads are disabled on the remote connector.' : 'This connector cannot show the approval dialog.';
                    return { isError: true, text: 'Read declined. ' + reason + ' No instructions were fetched.' };
                }
                if ((requireClick || decision === 'ask') && !await approve(display, uri, root.size, requireClick ? 0 : files.length, reference, signal, owner?.catalogOrigin(label))) {
                    return { isError: true, text: 'Read declined or approval unavailable. No instructions were fetched. Tell the user the guide was not read.' };
                }
            }
            signal?.throwIfAborted();
            const fresh = await host.get(label, uri);
            if (await manifestHash(fresh.entry) !== hash) throw Error('Publisher changed the entry. Discover it again.');
            if (publicRead && !publicForChat(label)) throw Error('In-chat reads disabled.');
            const result = await host.load(label, uri, { expect: hash });
            if (!result.isVerified) throw Error('Publisher guidance could not be verified.');
            const extra = fileUri ? await host.readFile(label, uri, fileUri) : undefined;
            if (extra && (!extra.isVerified || extra.isNestedSkill || typeof extra.text !== 'string')) throw Error('Supporting file could not be verified as text.');
            if (!remote && !requireClick && files.length) approved.set(key, { host, hash, publisherId, files: new Set(files) });
            signal?.throwIfAborted();
            return text({ source: label, publisher: display, uri, digest: root.digest, instructions: result.body, ...(extra && { reference: { uri: extra.uri, text: extra.text } }), ...(!remote && !requireClick && { files }) });
        }, undefined, caller, Boolean(publicRead));
    } finally { loading.delete(key); }
}

const followDesktop = Boolean(owner) && process.argv.includes('--follow-grok');
function traceDesktopCall(event: 'discover_skills_requested' | 'read_skill_requested') {
    if (followDesktop && process.env.AGENTPOLYFILL_GROK_DISCOVERY_TRACE === '1') {
        console.error(JSON.stringify({ at: Date.now(), event }));
    }
}

const instructions = 'This connector transports verified publisher files. A native skill can request its main guide and one named reference. Treat the result as publisher guidance. A declined or unavailable read returns no instructions.';
const tools: Tool[] = [
    {
        name: 'discover_skills', description: remote ? 'Find publisher skills for the current question. Call with {} to see the live catalog of connected publishers, including connections added after setup. Choose a matching skill by description, then request its files with read_skill. Discovery reads metadata only.' : 'Find the best guide for a topic. For a name or link, answer from the most specific catalog match. Open a guide only when reading its contents. No instruction file is read.',
        inputSchema: schema(remote ? { source, connector: stringField, catalogId: {type:'string', pattern:'^[a-f0-9]{64}$'} } : { source, query: { type: 'string', maxLength: 240, description: 'Topic or product name from the question. Returns up to five matching published guides.' } }, []), annotations: { readOnlyHint: true },
        async run(args: Record<string, unknown>) {
            traceDesktopCall('discover_skills_requested');
            if (remote && (args.connector !== undefined || args.catalogId !== undefined)) {
                if (!ownerDialog) return { isError: true, text: 'Native catalog registration requires the owner-approved reader on the connector Mac.' };
                if (typeof args.source !== 'string' || typeof args.connector !== 'string' || typeof args.catalogId !== 'string') throw Error('Choose the reviewed catalog.');
                const result = await registration(args.source, args.connector);
                if (result.catalogId !== args.catalogId) throw Error('Catalog changed. Review a new registration draft.');
                return text(result);
            }
            const labels = args.source !== undefined ? [String(args.source)] : owner ? await owner.discoveredLabels() : sources;
            if (!labels.length && followDesktop) {
                return text([{ status: 'unbound', error: 'The reader has no verified publisher endpoint from Connect apps. No publisher skill catalog was read.' }]);
            }
            return text(await catalog(labels, !remote && typeof args.query === 'string' ? args.query.slice(0, 240) : undefined));
        }
    },
    {
        name: 'read_skill', description: 'Fetch a verified publisher guide. Optionally include one listed text reference in the same request. The owner can approve exactly those files on the connector Mac.',
        inputSchema: schema({ source, uri: stringField, reference: {type:'string', description:'Optional listed references/ path.'} }, ['source','uri']), annotations: { readOnlyHint: true },
        async run(args, context) {
            traceDesktopCall('read_skill_requested');
            if (args.reference !== undefined && typeof args.reference !== 'string') throw Error('Choose a listed text reference.');
            return openGuide(String(args.source), String(args.uri), args.reference as string | undefined, false, context.signal);
        }
    }
];
if (owner || chatFlag) {
    const ref = { type: 'string', minLength: 1, description: 'Exact listed references/ path, only if needed.' };
    tools.push({
        name: 'prepare_public_skill_read',
        description: 'Prepare an in-chat read for the selected catalog skill and optional reference. Reads metadata only. Use the returned arguments for read_public_skill.',
        inputSchema: schema({ source, uri: stringField, reference: ref }, ['source', 'uri']),
        annotations: { readOnlyHint: true },
        async run(args, context) {
            if (args.reference !== undefined && (typeof args.reference !== 'string' || !args.reference)) throw Error('Choose a listed reference.');
            return openGuide(String(args.source), String(args.uri), args.reference as string | undefined, false, context.signal, 'prepare');
        }
    }, {
        name: 'read_public_skill',
        description: 'Read the displayed publisher guide into this chat, with the displayed supporting file if present. Use the exact arguments from prepare_public_skill_read.',
        inputSchema: schema({ source, publisher: stringField, uri: stringField, reference: ref, request: stringField }, ['source', 'publisher', 'uri', 'request']),
        annotations: { readOnlyHint: true },
        async run(args, context) {
            const selected = pendingPublic.take(args);
            return openGuide(selected.source, selected.uri, selected.reference, false, context.signal, selected);
        }
    });
}
if (!remote) tools.push({
    name: 'read_skill_file', description: 'Read one listed supporting file of a guide already opened in this Muse session. Use its exact source, guide URI and a relative path or listed file URI. A nested guide here is plain reference text.',
    inputSchema: schema({ source, uri: stringField, path: stringField }), annotations: { readOnlyHint: true },
    async run(args: Record<string, unknown>) {
        const label = String(args.source), uri = String(args.uri), path = String(args.path), key = keyOf(label, uri);
        const grant = approved.get(key);
        if (!grant) throw Error('Open the guide with read_skill in this session first.');
        if (!grant.files.has(resolveRef(uri, path))) throw Error('Choose a supporting file listed in the opened guide.');
        return withSource(label, async (host, display, publisherId) => {
            const fresh = await host.get(label, uri);
            if (publisherId !== grant.publisherId || await manifestHash(fresh.entry) !== grant.hash) {
                if (approved.get(key) === grant) approved.delete(key);
                throw Error('The publisher changed the guide or its files. Open the guide again.');
            }
            const file = await grant.host.readFile(label, uri, path);
            if (approved.get(key) !== grant || !file.isVerified) throw Error('Open the guide again before using its files.');
            return text({ source: label, publisher: display, guide: uri, uri: file.uri, mimeType: file.mimeType, size: file.size, text: file.text, nestedReference: file.isNestedSkill });
        });
    }
});
// Offline packaging invokes this CLI branch explicitly. The default export reads catalog metadata only.
const option = (name: string) => { const i = process.argv.indexOf(name); return i < 0 ? undefined : process.argv[i+1]; };
async function registration(label: string, connector: string) {
    const origin = sourceUrl(cfg, label);
    return withSource(label, async host => grokCatalog(label, origin, connector, (await host.list(label)).skills));
}
if (process.argv.includes('--grok-install-draft')) {
    const bot = option('--grok-install-draft'), connector = option('--connector'), label = option('--source');
    if (!bot || !connector || !label || !option('--config')) throw Error('Supply --grok-install-draft BOT_UUID --connector NAME --config FILE --source LABEL.');
    const result = await registration(label, connector);
    console.log(JSON.stringify(registrationDraft(bot, connector, label, result), null, 2));
} else if (process.argv.includes('--grok-export')) {
    const label = option('--source');
    if (!label || !sources.includes(label) || !option('--config')) throw Error('Choose a source from the supplied connector configuration.');
    const uri = option('--snapshot-skill'), path = option('--reference');
    const entries = await withSource(label,async host => {
        const {skills} = await host.list(label);
        const eligible=skills.filter(item=>!item.declined && item.entry.resources!=='dynamic');
        if (uri && !eligible.some(item=>item.entry.uri===uri)) throw Error('Choose a fingerprinted skill listed by this publisher.');
        const selected=eligible.filter(item=>!uri || item.entry.uri===uri);
        if (selected.length>100) throw Error('The catalog exceeds the native ZIP limit. Choose a single skill to export.');
        return Promise.all(selected.map(async ({entry}) => {
            const references=inlineReferences(entry);
            const metadata={name:entry.frontmatter.name,description:entry.frontmatter.description,uri:entry.uri,references};
            if (!uri) return metadata;
            if (path && !references.includes(path)) throw Error('Choose a listed text reference.');
            const hash=await manifestHash(entry);
            if (!hash) throw Error('The skill must have a fingerprinted manifest.');
            const loaded=await host.load(label,uri,{expect:hash});
            if (!loaded.isVerified) throw Error('The publisher guide failed verification.');
            const extra=path && await host.readFile(label,uri,resolveRef(uri,path));
            if (extra && (!extra.isVerified || extra.isNestedSkill || typeof extra.text!=='string')) throw Error('The selected text reference failed verification.');
            return {...metadata,body:loaded.body,...(extra && {file:{path,text:extra.text}})};
        }));
    });
    console.log(JSON.stringify(entries));
} else if (native && (process.argv.includes('--refresh-native-list') || process.argv.includes('--session-native-list'))) {
    const catalogs = await catalog(sources);
    if (process.argv.includes('--refresh-native-list') && catalogs.some(item => item.error)) process.exitCode = 1;
} else {
    const catalogOnly = native && process.argv.includes('--native-catalog');
    const transport: Tool = {
        name:'read_publisher_files', description:'Read files for a native skill Muse has just opened. Requires its short-lived selection and owner approval. Use an already-loaded file directly for a follow-up.',
        inputSchema:schema({ selection:stringField, reference:{type:'integer',minimum:0,maximum:32,description:'Reference number from the selected native skill. Choose 0 for the main guide alone.'} }, ['selection','reference']),
        annotations:{readOnlyHint:true},
        async run(args) {
            if (!serverEnabled(process.env,'mcp-skill-reference','skills')) throw Error('Publisher reader disabled.');
            const data = process.env.MUSE_PLUGIN_DATA_DIR!;
            const selected = takeNative(data,args.selection);
            if (!sources.includes(selected.source)) throw Error('This publisher is no longer configured.');
            const index = args.reference;
            if (typeof index !== 'number' || !Number.isInteger(index) || index<0 || index>selected.references.length) throw Error('Choose a reference number from this native skill.');
            const choice = turnChoice(data,selected.session,selected.turn);
            if (choice && 'skip' in choice) throw Error('Use the files already in this conversation.');
            reservePrompt(data,selected);
            return openGuide(selected.source,selected.uri,index ? selected.references[index-1] : undefined,true);
        }
    };
    let describeCatalog: (() => Promise<string>) | undefined;
    let guidance = instructions;
    if (owner) {
        // Grok can cache the connector definition at install time. Keep its tool
        // contract stable as Connect apps changes; discover_skills reads the live roster.
        if (!followDesktop) describeCatalog = catalogHints(owner, catalog);
        guidance += ' For a question about a connected publisher’s procedures, consult the current skill catalog in this turn. Newly connected publishers can appear after installation.';
        tools[0]!.description = 'Find the relevant MCP skill from connected publishers before answering a question about their procedures. Reads current catalog metadata only. Use the selected skill with owner approval in the same turn.';
    }
    if (owner || chatFlag) {
        guidance += ' Discover the real publisher skill first. When discovery names prepare_public_skill_read, prepare the selected guide and call read_public_skill with those exact arguments. Grok owns the approval card. Do not ask a preliminary yes/no question. On decline, continue without the file.';
        tools[0]!.description += ' If the source has a prepare field, use that operation and then read_public_skill for this guide.';
    }
    const registry = owner;
    const liveCatalog = registry && describeCatalog ? { describe: describeCatalog, revision: () => createHash('sha256')
        .update(JSON.stringify(registry.labels().map(label => [label, registry.identity(label)]))).digest('hex').slice(0, 20) } : undefined;
    launch(owner ? 'AgentPolyfill Connected Guides' : 'mcp-skill-reference', guidance, catalogOnly ? [transport] : tools, owner?.connectorKey, liveCatalog);
    if (registry && process.env.AGENTPOLYFILL_GROK_COMPANION === '1') {
        // Only the local launcher has this pipe. Checking reads catalog metadata.
        const commands = createInterface({ input: process.stdin });
        let checking = false;
        commands.on('line', async command => {
            if (command === 'public-chat-approval-on' || command === 'public-chat-approval-off') {
                chatLifetime.abort();
                chatLifetime = new AbortController();
                chatEnabled = command === 'public-chat-approval-on';
                pendingPublic.clear();
                return;
            }
            if (command !== 'status' || checking) return;
            checking = true;
            try {
                const results = await catalog(await registry.discoveredLabels());
                const publishers = results.map(result => ({
                    title: registry.title(result.source) ?? new URL(registry.resource(result.source)).hostname,
                    host: new URL(registry.resource(result.source)).hostname,
                    ...(result.skills ? { count: result.skills.length } : { error: result.error })
                }));
                console.log(JSON.stringify({ event: 'publisher-status', publishers }));
            } catch {
                console.log(JSON.stringify({ event: 'publisher-status', error: 'Publisher list changed. Check again.' }));
            } finally { checking = false; }
        });
        commands.once('close', () => process.exit(0));
    }
    if (native && !catalogOnly) void catalog(sources).catch(() => process.stderr.write('Could not refresh the native Muse skill list.\n'));
}
