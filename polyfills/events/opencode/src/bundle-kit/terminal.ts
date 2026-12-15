import { mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, rmdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join } from 'node:path';
import type { Family } from '../../../core/src/bundle/family.ts';
import { activePlugin, diagnosticRpc, inventoryReason, markerReason } from './diagnostics.ts';
import { bundleSettings, choicePath, copyFolder, copyVersion, off, ownerKey, ownerLabel, readChoice, stateDir, type BundleOptions } from './settings.ts';

export type Select = (question: { title: string; current: string; options: { title: string; value: string }[] }) => Promise<unknown>;
async function tryOffer(family: Family, options: BundleOptions, file: string, owner: string, select: Select, reverse: boolean, active: () => Promise<boolean>) {
    if (!reverse && readChoice(file) !== undefined) return false;
    const directory = dirname(file);
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    const lock = mkdtempSync(join(directory, 'asking-' + process.pid + '-'));
    try {
        for (const item of readdirSync(directory)) {
            const pid = /^asking-(\d+)-/.exec(item)?.[1];
            if (item === basename(lock) || !pid) continue;
            try {
                process.kill(Number(pid), 0);
            } catch (error) {
                if ((error as NodeJS.ErrnoException).code === 'ESRCH') {
                    try {
                        rmdirSync(join(directory, item));
                    } catch {
                        /* Another terminal removed it. */
                    }
                    continue;
                }
            }
            return 'busy';
        }
        if (!reverse && readChoice(file) !== undefined) return false;
        if (!(await active())) return false;
        const answers = ['Not now', 'Turn on'].map((value) => ({ title: value, value }));
        const name = ownerLabel(owner);
        const result = await select({
            title: `Turn on ${family.label} for ${name}? ${options.explain(name)} ` +
                `To change this later, choose "Change ${family.label} for ${name}" in the command palette.`,
            current: 'Not now',
            options: answers
        });
        if (!(await active())) return false;
        // Closing the entry that changes an answer leaves the answer as it was.
        if (reverse && result !== 'Turn on' && result !== 'Not now') return false;
        const staged = join(lock, 'answer');
        writeFileSync(staged, result === 'Turn on' ? 'on\n' : 'off\n', { mode: 0o600 });
        renameSync(staged, file);
        return true;
    } finally {
        rmSync(lock, { recursive: true, force: true });
    }
}

export async function offer(family: Family, options: BundleOptions, file: string, owner: string, select: Select, reverse = false, active = async () => true) {
    for (;;) {
        const result = await tryOffer(family, options, file, owner, select, reverse, active);
        if (result !== 'busy') return result;
        if (!(await active())) return false;
        await new Promise((resolve) => setTimeout(resolve, 200 + Math.random() * 200));
    }
}

type Location = { directory: string; workspaceID?: string };
export type TuiContext = {
    location?: Location;
    options?: Record<string, unknown>;
    data: { location: { default(): Location } };
    client: {
        rpc?(definition: ReturnType<typeof diagnosticRpc>): {
            status?(input: { includeServers: boolean }, options: { location: Location }): Promise<{ reasons: string[]; ready?: number }>;
        };
        plugin: { list(input: unknown): Promise<{ location: { directory: string }; data: { id: string; state: { status: string } }[] }> };
    };
    ui: { slot(input: { append: string; render(): null }): unknown; dialog: { select: Select }; toast: { show(input: unknown): unknown } };
    keymap: { layer(input: () => unknown): unknown };
};
export type Terminal = { id: string; setup(ctx: TuiContext): unknown };
export function withTerminal(family: Family, options: BundleOptions, previous: Terminal | undefined, owner: string) {
    return {
        ...previous,
        id: previous?.id ?? 'bundled-' + family.key + '.' + ownerKey(owner),
        async setup(ctx: TuiContext) {
            const cleanup = await previous?.setup(ctx);
            if (
                off(family, ctx.options) ||
                !process.stdin.isTTY ||
                !process.stdout.isTTY ||
                process.argv.some((a) => a === '--server' || a.startsWith('--server='))
            )
                return cleanup;
            const location = ctx.location ?? ctx.data.location.default();
            if (!location?.directory || !isAbsolute(location.directory) || location.workspaceID) return cleanup;
            const file = choicePath(family, stateDir(family, options.stateEnv), owner);
            let closed = false;
            const shown = new Set<string>();
            const warn = (message: string, repeat = false) => {
                if (closed || readChoice(file) === false || (!repeat && shown.has(message))) return;
                shown.add(message);
                ctx.ui.toast.show({ message, variant: 'warning' });
            };
            async function eligible(repeat = false) {
                if (closed || off(family, ctx.options)) return false;
                const inventory = await ctx.client.plugin?.list?.({ location }).catch(() => undefined);
                const full = activePlugin(inventory?.data, family.full);
                if (full === undefined || inventory?.location?.directory !== location.directory) {
                    warn(inventoryReason(family, owner), repeat);
                    return false;
                }
                if (full) return false;
                if (!activePlugin(inventory.data, owner)) {
                    warn(`OpenCode could not confirm the active plugin "${ownerLabel(owner)}" through plugin.list (run opencode plugin list).`, repeat);
                    return false;
                }
                if (!copyVersion(family, options)) {
                    warn(markerReason(family, owner), repeat);
                    return false;
                }
                return true;
            }
            async function reasons(includeServers: boolean) {
                const rpc = ctx.client.rpc?.(diagnosticRpc(family, owner));
                const answer = await rpc?.status?.({ includeServers }, { location }).catch(() => undefined);
                const lines = answer?.reasons ?? [];
                if (includeServers && Number.isSafeInteger(answer?.ready))
                    return [`${answer!.ready} configured · ${lines.length} skipped`, ...lines];
                return lines;
            }
            async function ask(reverse = false) {
                if (!(await eligible(reverse))) return;
                const lines = reverse ? await reasons(true) : [];
                const changed = await offer(family, options, file, owner, q => {
                    if (!reverse) return ctx.ui.dialog.select(q);
                    const current = readChoice(file) ?? !bundleSettings(family, copyFolder(options)).ask;
                    const name = ownerLabel(owner);
                    const title = [`${family.label} for ${name} · ${current ? 'On' : 'Off'}`, options.explain(name),
                        ...lines.slice(0, 4), ...(lines.length > 4 ? [`And ${lines.length - 4} more`] : [])].join('\n');
                    return ctx.ui.dialog.select({
                        title, current: current ? 'Turn on' : 'Not now',
                        options: [{ title: 'Off', value: 'Not now' }, { title: 'On', value: 'Turn on' }]
                    });
                }, reverse, eligible);
                if (reverse && changed && !closed)
                    ctx.ui.toast.show({ message: `${family.label} for ${ownerLabel(owner)} is ${readChoice(file) ? 'on' : 'off'}.`, variant: 'info' });
            }
            // Each local terminal presents one selection dialog at a time.
            const key = Symbol.for(`org.agentpolyfill.${family.key}.opencode.terminal.v1`);
            const queue = Symbol.for('org.agentpolyfill.opencode.terminal.v1');
            const shared = globalThis as typeof globalThis & Record<symbol, Promise<void> | undefined>;
            const enqueue = (reverse = false) => {
                return shared[queue] = shared[key] = Promise.all([shared[queue], shared[key]])
                    .then(() => ask(reverse))
                    .catch(() => {
                        ctx.ui.toast.show({ message: `Could not change ${family.label} for ${ownerLabel(owner)}.`, variant: 'warning' });
                    });
            };
            const available = await eligible();
            if (available || shown.size) {
                if (available) for (const why of await reasons(false)) warn(why);
                ctx.ui.slot({
                    append: 'app',
                    render() {
                        ctx.keymap.layer(() => ({
                            mode: 'global',
                            commands: [
                                {
                                    id: family.key + '.' + ownerKey(owner),
                                    title: `Change ${family.label} for ${ownerLabel(owner)}`,
                                    group: 'Plugins',
                                    palette: true,
                                    run: () => enqueue(true)
                                }
                            ]
                        }));
                        return null;
                    }
                });
                if (available && bundleSettings(family, copyFolder(options)).ask) enqueue();
            }
            return async () => {
                closed = true;
                if (typeof cleanup === 'function') await cleanup();
            };
        }
    };
}
