import { readFileSync, writeSync } from 'node:fs';
import { basename } from 'node:path';
import type { Family } from '../../../core/src/bundle/family.ts';
import { bundleClaims } from './claims.ts';
import { copyHooks, inventory } from './inventory.ts';
import { bundleChoice, helpNotice } from './policy.ts';
import type { BundleOptions, Json, Listener, MuseHost } from './types.ts';

export type { BundleOptions, Member, OwnerScope, Registration, Service, Tool } from './types.ts';

export async function runMuseBundle(family: Family, options: BundleOptions, host: MuseHost, listen: Listener) {
    const { key, label } = family;
    const { version } = options;
    const copy = { family, options };
    const env = process.env;
    const argv = process.argv.slice(2);
    const hooks = copyHooks(options);
    const hook = Object.entries(hooks).find(([kind]) => argv[1] === '--' + kind)?.[1];
    const event = hook?.event;
    function usageError(): never {
        writeSync(2, `This ${label} command needs a Muse Code session and its startup arguments. In Muse Code, type ${key} help.\n`);
        process.exit(1);
    }
    if (!env.MUSE_PLUGIN_ID || !argv[0]?.startsWith('--' + key + '=') || argv.length !== (event ? 2 : 1) ||
        (basename(process.argv[1] ?? '') === key + '-prompt.mjs' && event !== 'UserPromptSubmit')) return usageError();
    if (argv[0] !== '--' + key + '=' + version) {
        // A stale hook may lack the startup flag suppressing Node's pending SQLite warning.
        if (event && env.MUSE_SESSION_ID) process.exit(0);
        return usageError();
    }
    let input: Json = {};
    if (event) {
        try { input = JSON.parse(readFileSync(0, 'utf8')); }
        catch { return usageError(); }
        if (!input || typeof input !== 'object' || Array.isArray(input)) return usageError();
        if (input.hook_event_name !== event || !env.MUSE_SESSION_ID || input.session_id !== env.MUSE_SESSION_ID) return;
        const prefix = ('plugin:' + env.MUSE_PLUGIN_ID + ':' + key + '-copy').replace(/[^a-zA-Z0-9_]/g, '_');
        if (hook?.tool && input.tool_name !== 'mcp__' + prefix + '__' + hook.tool) return;
    }
    let view;
    try { view = inventory(copy, host, env, options.executable); }
    catch { /* An unknown host profile cannot authorize service. */ }

    const name = env.MUSE_PLUGIN_ID + '-' + key;
    const identity = { name, title: name, version };
    const quiet = () => listen({
        ...identity, instructions: '', tools: () => [], endAfterList: true,
        call: async () => ({ text: label + ' is inactive.', isError: true }), onClose: () => process.exit(0)
    });
    if (!view) {
        if (!event) quiet();
        return;
    }
    const { self, session, members } = view;
    if (event === 'UserPromptSubmit' && env.MUSE_THREAD_ID === session && view.interactive) {
        // A bare decline belongs to one family. Use a named decline when the owner carries several.
        const consent = (member: typeof self) => member.otherCopies || options.decline ? copy :
            { family, options: { ...options, decline: 'not now for' } };
        const prompt = String(input.prompt ?? '');
        if (prompt.trim().toLowerCase() === key + ' help') {
            // A single hook prints the explanation for every participating owner.
            if (members.some(m => m.owner < self.owner)) return;
            const reason = members.map(m => helpNotice(consent(m), m.owner, m.permitted)).join('\n\n');
            process.stdout.write(JSON.stringify({ decision: 'block', reason }));
            return;
        }
        const notice = bundleChoice(consent(self), self.base, self.owner, prompt, true, members.map(m => m.owner), self.ask);
        if (notice) {
            process.stdout.write(JSON.stringify(notice));
            return;
        }
    }
    // A leader can still deliver another owner's notices after its own permission is withdrawn.
    if (!self.permitted && (!event || !view.interactive || !members.some(m => m.permitted))) {
        if (!event) quiet();
        return;
    }
    if (event && !options.hook) return;
    const claims = bundleClaims(label, view);
    if (event) {
        const result = await options.hook!(event, input, session, await claims.held());
        if (result) process.stdout.write(JSON.stringify(result));
        return;
    }
    let owners: string[];
    try { owners = await claims.acquire(); }
    catch { quiet(); return; }
    if (!owners.length) { quiet(); return; }

    const scopes = members.filter(m => owners.includes(m.owner)).map(m => ({
        owner: m.owner, id: m.owner, root: m.root, folder: m.folder, state: m.base, dataDir: m.dataDir,
        servers: m.table.servers, ask: m.ask
    }));
    const held = new Set(owners);
    async function release(owner: string) {
        if (!held.delete(owner)) return;
        try { await claims.release(owner); }
        catch { void close(); }
    }
    const starting = Promise.resolve().then(() => options.serve(scopes, session, release));
    const parent = process.ppid;
    let stopping = false;
    async function close() {
        if (stopping) return;
        stopping = true;
        setTimeout(() => process.exit(0), 8000).unref();
        try { await (await starting).close(); }
        finally {
            await Promise.allSettled(owners.map(release));
            process.exit(0);
        }
    }
    for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.once(signal, () => void close());
    setInterval(() => { if (process.ppid !== parent) void close(); }, 3000).unref();
    let service;
    try { service = await starting; }
    catch (error) {
        await Promise.allSettled(owners.map(release));
        throw error;
    }
    if (stopping) return;
    const onClose = () => void close();
    if ('listen' in service) {
        service.listen({ ...identity, tools: options.tools, onClose });
        return;
    }
    const allowed = new Set(options.tools);
    listen({
        ...identity, instructions: service.instructions,
        tools: () => service.tools().filter(t => allowed.has(t.name)),
        call: (tool, args, meta) => allowed.has(tool) ? service.call(tool, args, meta) :
            Promise.resolve({ text: 'Unknown ' + label + ' tool.', isError: true }),
        onClose
    });
}
