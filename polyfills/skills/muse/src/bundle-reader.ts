import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { DEFAULT_IDENTITY } from '../../core/src/identity.ts';
import { choicePermits } from '../../../events/muse/src/bundle-kit/policy.ts';
import { Connection } from '../../core/src/wire.ts';
import { SkillsHost, declarationOf, keyOf, manifestHash, resolveRef } from '../../core/src/skills.ts';
import { describeError, LocalError } from '../../core/src/untrusted.ts';
import { mergeServerTables } from '../../core/src/upstream.ts';
import { schema, stringField } from '../../../../tools/muse-grok/runtime.ts';
import type { Member, OwnerScope, Service } from '../../../events/muse/src/bundle-host.ts';
import { selectionState } from './bundle-hooks.ts';
import { catalogRoutes, publishRoutes } from './bundle-stubs.ts';
import { reservePrompt, takeNative, turnChoice } from './activation.ts';
import { inlineReferences } from './routes.ts';
import { ReadDialog } from './read-dialog.ts';

const { listSkills, loadSkill, readSkillFile, listSkillDirectory } = DEFAULT_IDENTITY;
export const tools = [listSkills, loadSkill, readSkillFile, listSkillDirectory];
const exec = promisify(execFile);
const refuse = (message: string): never => { throw new LocalError(message); };
const result = (value: unknown) => ({ text: JSON.stringify(value) });

export function skillsService(scopes: OwnerScope[], session: string, version: string,
    current: () => Map<string, Member['table']>, release: (owner: string) => Promise<void>): Service {
    const active = new Map(scopes.map(s => [s.owner, s]));
    const { table, sourceOf } = mergeServerTables(scopes.map(s => ({ owner: s.owner, table: { servers: s.servers, skipped: {} } })));
    const wires = new Map<string, Connection>();
    const held = new Map<string, { host: SkillsHost; hash: string; file?: { uri: string; text?: string } }>();
    const loading = new Set<string>();
    /** Why a publisher's last listing failed, by server, until one succeeds. */
    const listFailed = new Map<string, string>();
    const shutdown = new AbortController();
    let asking = false;

    function permitted(name: string, view: ReturnType<typeof current>) {
        const source = sourceOf(name);
        const now = source && view.get(source.owner)?.servers[source.name];
        return Boolean(source && active.has(source.owner) && now && JSON.stringify(now) === JSON.stringify(table.servers[name]));
    }
    function check(name: string) {
        if (!permitted(name, current())) refuse('This publisher is no longer enabled for Skills.');
    }
    const retiring = new Map<string, Promise<void>>();
    function retire(owner: string) {
        const scope = active.get(owner);
        if (!scope) return;
        active.delete(owner);
        const stopped = Promise.allSettled(Object.keys(scope.servers).map(name => wires.get(name)?.close()));
        const finished = stopped.then(async () => {
            await pending?.catch(() => {});
            try { publishRoutes(owner, scope.state, session); }
            finally { await release(owner); }
        });
        retiring.set(owner, finished);
        void finished.catch(() => process.stderr.write('Could not retire the native Skills catalog.\n'));
    }
    function inspect() {
        const view = current();
        for (const id of active.keys()) {
            if (!view.has(id)) retire(id);
        }
        return view;
    }
    function specs() {
        const view = inspect();
        if (!active.size) return [];
        const server = { type: 'string', enum: Object.keys(table.servers).filter(name => permitted(name, view)) };
        const uri = stringField, path = stringField;
        return [
            { name: listSkills, description: 'List verified-guide metadata and native skill names from participating publishers.', inputSchema: schema({ server }, []) },
            { name: loadSkill, description: 'Read a guide after native skill activation and Read once approval. Include one listed reference by number.', inputSchema:
                schema({ server, uri, selection: stringField, reference: { type: 'integer', minimum: 0, maximum: 32 } }, ['server','uri','selection']) },
            { name: readSkillFile, description: 'Return the verified supporting file already read with this guide in this session.', inputSchema: schema({ server, uri, path }) },
            { name: listSkillDirectory, description: 'List a directory in the verified manifest of an opened guide.', inputSchema: schema({ server, uri, path }, ['server','uri']) }
        ].map(t => ({ ...t, annotations: { readOnlyHint: true } }));
    }

    async function refresh() {
        const view = inspect();
        async function list(name: string) {
            let wire = wires.get(name);
            listFailed.delete(name);
            try {
                if (!wire?.connected) {
                    wire = new Connection(name, table.servers[name]!, { client: { name: 'mcp-skills-muse', version } });
                    wires.set(name, wire);
                    await wire.connect(5000);
                }
                if (permitted(name, view) && declarationOf(wire).declared) {
                    return (await new SkillsHost(() => wire, { cacheBytes: 0 }).list(name)).skills;
                }
            } catch (error) { listFailed.set(name, describeError(error)); } // It has no current native entries.
            await wire?.close();
            return [];
        }
        const listed = [];
        const names = Object.keys(table.servers).filter(name => permitted(name, view));
        for (let i = 0; i < names.length; i += 4) {
            const batch = names.slice(i, i + 4).filter(name => permitted(name, view));
            listed.push(...(await Promise.all(batch.map(list))).flat());
        }
        const now = inspect();
        const rows = listed.filter(item => permitted(item.label, now));
        return [...active.values()].flatMap(scope => {
            const routes = catalogRoutes(scope.owner, rows.filter(item => sourceOf(item.label)?.owner === scope.owner));
            publishRoutes(scope.owner, scope.state, session, routes);
            return routes;
        });
    }

    let pending: ReturnType<typeof refresh> | undefined;
    function catalog() {
        pending ??= refresh().finally(() => { pending = undefined; });
        return pending;
    }
    const ready = catalog().catch(() => []);
    const choices = setInterval(() => {
        for (const scope of active.values()) if (!choicePermits(scope.state, scope.ask)) retire(scope.owner);
    }, 500).unref();
    return {
        instructions: 'Use list_skills to find a publisher skill. Open its native name with Muse read_skill. The resulting selection permits asking to load that guide once.',
        tools: specs,
        async call(name, args) {
            try {
                await ready;
                const server = typeof args.server === 'string' ? args.server : '';
                if (name === listSkills) {
                    const view = inspect();
                    const missing = [...active.keys()].flatMap(id => Object.entries(view.get(id)?.skipped ?? {})
                        .filter(([name]) => !server || name === server)
                        .map(([server, unavailable]) => ({ server, unavailable })));
                    if (server && missing.length) return result(missing);
                    if (args.server !== undefined) check(server);
                    const rows = await catalog();
                    const failed = [...listFailed].filter(([name]) => permitted(name, view) && (!server || name === server))
                        .map(([server, why]) => ({ server, unavailable: `Its skills could not be listed (${why}). List skills again to retry.` }));
                    return result([...rows.filter(r => !server || r.source === server), ...missing, ...failed]);
                }
                if (args.server !== undefined) check(server);
                const scope = active.get(sourceOf(server)?.owner ?? '');
                const wire = wires.get(server);
                if (!scope || !wire?.connected || typeof args.uri !== 'string') return refuse('Choose a listed server and skill URI.');
                const uri = args.uri, key = keyOf(server, uri);
                if (name === loadSkill) {
                    if (loading.has(key) || asking) return refuse('A guide approval is already in progress.');
                    loading.add(key);
                    held.delete(key);
                    try {
                        const data = selectionState(scope.state, session);
                        let selection;
                        try { selection = takeNative(data, args.selection); }
                        catch { return refuse('Open the native skill in this Muse session for a fresh selection.'); }
                        if (selection.session !== session || selection.source !== server || selection.uri !== uri)
                            return refuse('Open this publisher skill in this Muse session first.');
                        const allowedTurn = () => {
                            const choice = turnChoice(data, session, selection.turn);
                            if (choice && 'skip' in choice) refuse('Use the files already in this conversation.');
                        };
                        allowedTurn();
                        const index = args.reference ?? 0;
                        if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index > selection.references.length)
                            return refuse('Choose a listed reference number.');
                        const ref = selection.references[index - 1];
                        const host = new SkillsHost(label => label === server ? wire : undefined, { cacheBytes: 0 });
                        const item = (await host.list(server)).skills.find(item => item.entry.uri === uri && !item.declined);
                        if (!item || item.entry.resources === 'dynamic' || (ref && !inlineReferences(item.entry).includes(ref)))
                            return refuse('The publisher listing changed. Open its native skill again.');
                        const root = item.entry.resources.find(r => r.uri === uri);
                        const hash = await manifestHash(item.entry);
                        if (!root || !hash) return refuse('The guide has no verified manifest.');
                        try { reservePrompt(data, selection); }
                        catch { return refuse('A new approval for this guide is unavailable on this turn.'); }
                        const cfg = table.servers[server]!;
                        const publisher = 'url' in cfg ? server + ' (' + cfg.url + ')' : server;
                        const message = 'Read ' + uri + ' from ' + publisher + ' (' + root.size + ' bytes) into this conversation?' +
                            (ref ? '\nAlso read this supporting file: ' + ref : '');
                        if (asking || process.platform !== 'darwin') return refuse('Read declined or approval unavailable. No instructions were fetched.');
                        asking = true;
                        let yes = false;
                        try {
                            const reply = await exec('/usr/bin/osascript', ['-e', ReadDialog.Script, message], { timeout: 50000, signal: shutdown.signal });
                            yes = reply.stdout.trim() === 'Read once';
                        } catch { /* Closing the dialog declines this read. */ }
                        finally { asking = false; }
                        if (!yes) return refuse('Read declined. No instructions were fetched.');
                        check(server);
                        allowedTurn();
                        if (await manifestHash((await host.get(server, uri)).entry) !== hash) return refuse('The guide changed. Open it again.');
                        const guide = await host.load(server, uri, { expect: hash });
                        if (!guide.isVerified) return refuse('Guide verification failed.');
                        const file = ref ? await host.readFile(server, uri, ref) : undefined;
                        if (file && (!file.isVerified || file.isNestedSkill || typeof file.text !== 'string')) return refuse('Reference verification failed.');
                        check(server);
                        allowedTurn();
                        held.set(key, { host, hash, file: file && { uri: file.uri, text: file.text } });
                        return result({ source: server, uri, instructions: guide.body, reference: file && { uri: file.uri, text: file.text } });
                    } finally { loading.delete(key); }
                }
                const grant = held.get(key);
                if (!grant) return refuse('Open and approve this guide in this session first.');
                if (await manifestHash((await grant.host.get(server, uri)).entry) !== grant.hash) {
                    held.delete(key);
                    return refuse('The publisher changed the guide. Open it again.');
                }
                check(server);
                if (held.get(key) !== grant) return refuse('Open the guide again.');
                if (name === listSkillDirectory) return result(await grant.host.listDirectory(server, uri, String(args.path ?? '')));
                if (name !== readSkillFile || typeof args.path !== 'string' || !grant.file || resolveRef(uri, args.path) !== grant.file.uri)
                    return refuse('Open the native skill and select this supporting file for approval.');
                return result({ source: server, ...grant.file });
            } catch (error) { return { text: describeError(error), isError: true }; }
        },
        async close() {
            shutdown.abort();
            clearInterval(choices);
            for (const id of active.keys()) retire(id);
            await Promise.allSettled(retiring.values());
        }
    };
}
