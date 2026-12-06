import { mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, rmdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundleSettings, choicePath, ownerKey, ownerLabel, readChoice } from './bundle-settings.ts';
import { stateDir } from './state.ts';

type Select = (question: { title: string; current: string; options: { title: string; value: string }[] }) => Promise<unknown>;
async function tryOffer(file: string, owner: string, select: Select, reverse: boolean, active: () => Promise<boolean>) {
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
        const options = ['Not now', 'Turn on'].map((value) => ({ title: value, value }));
        const name = ownerLabel(owner);
        const result = await select({
            title: `Turn on Events for ${name}? ${name}'s servers can then notify OpenCode (for example when a job finishes), and OpenCode starts a turn in this session when they do. ` +
                `To change this later, choose "Change Events for ${name}" in the command palette.`,
            current: 'Not now',
            options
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

export async function offer(file: string, owner: string, select: Select, reverse = false, active = async () => true) {
    for (;;) {
        const result = await tryOffer(file, owner, select, reverse, active);
        if (result !== 'busy') return result;
        if (!(await active())) return false;
        await new Promise((resolve) => setTimeout(resolve, 200 + Math.random() * 200));
    }
}

type Location = { directory: string; workspaceID?: string };
type TuiContext = {
    location?: Location;
    options?: { off?: boolean };
    data: { location: { default(): Location } };
    client: {
        plugin: { list(input: unknown): Promise<{ location: { directory: string }; data: { id: string; state: { status: string } }[] }> };
    };
    ui: { slot(input: { append: string; render(): null }): unknown; dialog: { select: Select }; toast: { show(input: unknown): unknown } };
    keymap: { layer(input: () => unknown): unknown };
};
type Terminal = { id: string; setup(ctx: TuiContext): unknown };
export function withEventsTerminal(previous: Terminal | undefined, owner: string) {
    return {
        ...previous,
        id: previous?.id ?? 'bundled-events.' + ownerKey(owner),
        async setup(ctx: TuiContext) {
            const cleanup = await previous?.setup(ctx);
            if (
                process.env.MCP_EVENTS_OFF === '1' ||
                ctx.options?.off === true ||
                !process.stdin.isTTY ||
                !process.stdout.isTTY ||
                process.argv.some((a) => a === '--server' || a.startsWith('--server='))
            )
                return cleanup;
            const location = ctx.location ?? ctx.data.location.default();
            if (!location?.directory || !isAbsolute(location.directory) || location.workspaceID) return cleanup;
            const file = choicePath(stateDir(), owner);
            let closed = false;
            async function eligible() {
                const inventory = await ctx.client.plugin.list({ location }).catch(() => undefined);
                return (
                    !closed &&
                    process.env.MCP_EVENTS_OFF !== '1' &&
                    inventory?.location?.directory === location.directory &&
                    inventory.data.some((row) => row.id === owner && row.state?.status === 'active') &&
                    !inventory.data.some((row) => row.id === 'mcp-events' && row.state?.status === 'active')
                );
            }
            async function ask(reverse = false) {
                if (!(await eligible())) return;
                await offer(file, owner, (q) => ctx.ui.dialog.select(q), reverse, eligible);
            }
            // Each local terminal presents one selection dialog at a time.
            const key = Symbol.for('org.agentpolyfill.events.opencode.terminal.v1');
            const shared = globalThis as typeof globalThis & { [key]?: Promise<void> };
            const enqueue = (reverse = false) => {
                shared[key] = (shared[key] ?? Promise.resolve())
                    .then(() => ask(reverse))
                    .catch(() => {
                        ctx.ui.toast.show({ message: `Could not change Events for ${ownerLabel(owner)}.`, variant: 'warning' });
                    });
            };
            if (await eligible()) {
                ctx.ui.slot({
                    append: 'app',
                    render() {
                        ctx.keymap.layer(() => ({
                            mode: 'global',
                            commands: [
                                {
                                    id: 'events.' + ownerKey(owner),
                                    title: `Change Events for ${ownerLabel(owner)}`,
                                    group: 'Plugins',
                                    palette: true,
                                    run: () => enqueue(true)
                                }
                            ]
                        }));
                        return null;
                    }
                });
                if (bundleSettings(fileURLToPath(new URL('.', import.meta.url))).ask) enqueue();
            }
            return async () => {
                closed = true;
                if (typeof cleanup === 'function') await cleanup();
            };
        }
    };
}
