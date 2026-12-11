import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, writeSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { Family } from '../../../core/src/bundle/family.ts';
import { bundleClaims } from './claims.ts';
import { copyHooks, inventory, ownData, warnOnce } from './inventory.ts';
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
    const issues = new Set<string>(), onRequest = new Set<string>();
    try { view = inventory(copy, host, env, options.executable, (reason, asked) => (asked ? onRequest : issues).add(reason)); }
    catch { issues.add('This copy cannot confirm the Muse plugin inventory, so run muse plugins list --json to check the installation.'); }
    const inactive = (reasons: Iterable<string>) => [`${label} for ${env.MUSE_PLUGIN_ID} is inactive.`, ...reasons].join('\n');
    // An unprompted notice appears once in a session. A copy with nowhere to record that shows none.
    function firstNotice(reason: string) {
        const data = ownData(env), session = env.MUSE_SESSION_ID;
        if (!data || !session) return false;
        try {
            const dir = join(data, family.names.data);
            mkdirSync(dir, { recursive: true, mode: 0o700 });
            const file = join(dir, 'notice-' + createHash('sha256').update(reason).digest('hex').slice(0, 16));
            try { if (readFileSync(file, 'utf8') === session) return false; } catch { /* Nothing was shown yet. */ }
            writeFileSync(file, session, { mode: 0o600 });
            return true;
        } catch { return false; }
    }
    const prompt = String(input.prompt ?? '').trim().toLowerCase();
    const help = prompt === key + ' help';

    const name = env.MUSE_PLUGIN_ID + '-' + key;
    const identity = { name, title: name, version };
    const quiet = (reason = '') => listen({
        ...identity, instructions: reason, tools: () => [], endAfterList: true,
        call: async () => ({ text: reason || label + ' is inactive.', isError: true }), onClose: () => process.exit(0)
    });
    if (!view) {
        const all = [...issues, ...onRequest];
        if (!event) {
            all.forEach(warnOnce);
            quiet(all.join('\n'));
        } else if (event === 'UserPromptSubmit' && env.MUSE_THREAD_ID === env.MUSE_SESSION_ID && all.length) {
            const owner = env.MUSE_PLUGIN_ID.toLowerCase();
            const choice = [`turn on ${key} for`, `turn off ${key} for`, options.decline ?? `skip ${key} for`]
                .some(prefix => prompt === prefix + ' ' + owner || prompt === prefix + ' ' + owner + '.');
            if (help || choice) process.stdout.write(JSON.stringify({ decision: 'block', reason: inactive(all) }));
            else if (issues.size && firstNotice([...issues].join('\n'))) process.stdout.write(JSON.stringify({ systemMessage: inactive(issues) }));
        }
        return;
    }
    const { self, session, members } = view;
    if (event === 'UserPromptSubmit' && env.MUSE_THREAD_ID === session && view.interactive) {
        // A bare decline belongs to one family. Use a named decline when the owner carries several.
        const consent = (member: typeof self) => member.otherCopies || options.decline ? copy :
            { family, options: { ...options, decline: 'not now for' } };
        if (help) {
            // A single hook prints the explanation for every participating owner.
            if (members.some(m => m.owner < self.owner)) return;
            const reasons = new Set([...issues, ...members.filter(m => m.permitted).flatMap(m => Object.values(m.table.skipped))]);
            const reason = [...members.map(m => helpNotice(consent(m), m.owner, m.permitted)), ...reasons].join('\n\n');
            process.stdout.write(JSON.stringify({ decision: 'block', reason }));
            return;
        }
        const notice = bundleChoice(consent(self), self.base, self.owner, String(input.prompt ?? ''), true, members.map(m => m.owner), self.ask);
        if (notice) {
            if ('reason' in notice) {
                const reasons = new Set([...issues, ...Object.values(self.table.skipped)]);
                notice.reason = [notice.reason, ...reasons].join('\n');
            }
            process.stdout.write(JSON.stringify(notice));
            return;
        }
    }
    if (help && event === 'UserPromptSubmit' && env.MUSE_THREAD_ID === session && issues.size && !view.interactive) {
        process.stdout.write(JSON.stringify({ systemMessage: [...issues].join('\n') }));
        return;
    }
    // A leader can still deliver another owner's notices after its own permission is withdrawn.
    if (!self.permitted && (!event || !view.interactive || !members.some(m => m.permitted))) {
        if (!event) {
            issues.forEach(warnOnce);
            quiet([...issues].join('\n'));
        } else if (event === 'UserPromptSubmit' && issues.size && env.MUSE_THREAD_ID === session && firstNotice([...issues].join('\n'))) {
            process.stdout.write(JSON.stringify({ systemMessage: inactive(issues) }));
        }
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
        servers: m.table.servers, ...(Object.keys(m.table.skipped).length && { skipped: m.table.skipped }), ask: m.ask
    }));
    const reasons = new Set(scopes.flatMap(s => Object.values(s.skipped ?? {})));
    reasons.forEach(warnOnce);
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
        ...identity, instructions: [service.instructions, ...[...reasons].map(reason => 'Not available: ' + reason)].join('\n'),
        tools: () => service.tools().filter(t => allowed.has(t.name)),
        async call(tool, args, meta) {
            if (!allowed.has(tool)) return { text: 'Unknown ' + label + ' tool.', isError: true };
            const result = await service.call(tool, args, meta);
            return tool === options.listing && reasons.size ? { ...result, text: [result.text, ...reasons].join('\n') } : result;
        },
        onClose
    });
}
