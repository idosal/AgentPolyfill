import { unwatchFile, watchFile } from 'node:fs';
import { join } from 'node:path';
import type { Family } from '../../../core/src/bundle/family.ts';
import { captureDeclarations, hostContext } from './declarations.ts';
import type { Plugin } from './opencode.ts';
import { createRegistry, type Member } from './registry.ts';
import type { BundleSurface } from './scope.ts';
import {
    bundleSettings, choicePath, copyFolder, copyVersion, off, ownerKey, ownerLabel, ownerPackage, readChoice, stateDir, type BundleOptions
} from './settings.ts';

export function serverKit(family: Family, options: BundleOptions) {
    const { fullStarted, location, members, namespaceFor, ownerScope, reconcile } = createRegistry(family, options);
    const withServer = (surface: BundleSurface) => (previous: Plugin, owner: string): Plugin => {
        if (!owner || previous.id !== owner || owner === family.full)
            throw new Error(`Invalid ${family.label} owner "${ownerLabel(String(owner))}". ` + (previous.id === family.full || !previous.id
                ? 'Set a distinct id on the default export of the server module in package.json exports["."] or main.'
                : `Use the default export’s id ("${ownerLabel(previous.id)}") from the server module in package.json exports["."] or main.`));
        return {
            ...previous,
            async setup(context) {
                if (off(family, context.options)) return previous.setup(context);
                const version = copyVersion(family, options);
                if (!version) return previous.setup(context);
                const folder = copyFolder(options);
                const settings = bundleSettings(family, folder);
                const state = stateDir(family, options.stateEnv);
                const choice = choicePath(family, state, owner);
                const permitted = () => readChoice(choice) ?? !settings.ask;
                const scope = captureDeclarations(context, permitted);
                const cleanup = await previous.setup(scope.ownerContext);
                const ctx = hostContext(context);
                const { group, forget } = location(ctx);
                const member: Member = {
                    owner, version, folder, ...ownerPackage(folder, family, owner), ...settings, scope, ctx,
                    start: surface.start, environment: options.environment, resume: options.resume,
                    base: join(state, family.names.owners, ownerKey(owner)),
                    get allowed() { return this.fullObserved === false && permitted(); }
                };
                // Inventory also detects full plugins that don't announce themselves.
                const observe = async () => {
                    const inventory = await ctx.plugin?.list().catch(() => undefined);
                    if (!inventory) return false;
                    const seen = inventory.data.some(row => row.id === family.full && row.state.status === 'active');
                    if (member.fullObserved === seen) return false;
                    member.fullObserved = seen;
                    return true;
                };
                await observe();
                group.members.set(owner, member);
                const remove = async (resume = false) => {
                    if (group.members.get(owner) === member) group.members.delete(owner);
                    try { await reconcile(group, resume); }
                    finally {
                        try { await cleanup?.(); } finally { forget(); }
                    }
                };
                const namespace = namespaceFor(owner);
                const register = async () => {
                    await reconcile(group);
                    return ctx.tool.transform(editor => {
                        if (!members(group, member).length) return;
                        editor.namespace({ name: namespace, description: surface.description });
                        for (const tool of surface.tools) editor.add({
                            ...tool, options: { namespace, codemode: false },
                            async execute(input, call) {
                                await reconcile(group);
                                const scopes = members(group, member).map(m => ownerScope(group, member, m));
                                if (!scopes.length) return { content: 'This copy is inactive.' };
                                const result = await surface.serve(scopes, tool.name, input, call);
                                return typeof result === 'string' ? { content: result } : result;
                            }
                        });
                    });
                };
                const registration = await register().catch(async error => { await remove(true); throw error; });
                const refresh = () => {
                    void reconcile(group, true).then(() => ctx.tool.reload?.()).catch(() => {});
                };
                watchFile(choice, { interval: 250, persistent: false }, refresh);
                const changes = new AbortController();
                void (async () => {
                    for await (const _ of ctx.event.subscribe({ types: ['plugin.updated'], signal: changes.signal })) {
                        const changed = await observe();
                        if (changes.signal.aborted) break;
                        await reconcile(group, true);
                        if (changed) await ctx.tool.reload?.();
                    }
                })().catch(() => {});
                let closed = false;
                return async () => {
                    if (closed) return;
                    closed = true;
                    changes.abort();
                    unwatchFile(choice, refresh);
                    if (group.members.get(owner) === member) group.members.delete(owner);
                    try { await registration.dispose(); } finally { await remove(); }
                };
            }
        };
    };
    return { fullStarted, withServer };
}
