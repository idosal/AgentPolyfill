import assert from 'node:assert/strict';

export type ConsentOptions = {
    native?: boolean;
    interactive?: boolean;
    full?: boolean;
    off?: boolean;
    noRuntime?: boolean;
    namedRuntime?: string;
    uname?: string;
    unreadable?: boolean;
    duplicate?: boolean;
    loseAllocation?: boolean;
    writeFails?: () => boolean;
    read?: () => Promise<unknown>;
    claimed?: Set<string>;
    peerHolder?: string;
    inventory?: boolean;
};

export function consentHost(owner: string, settings: string | undefined, store: Map<string, unknown>, options: ConsentOptions = {}) {
    const logs: { text: string; to: string }[] = [];
    const registered: string[] = [];
    const visibility = new Map<string, boolean | undefined>();
    const spawned: string[][] = [];
    const routes: string[] = [];
    let inCommand = false;
    const commands: string[] = [], notices: string[] = [], releases: string[] = [], allocations: string[] = [];
    let holder = options.peerHolder;
    let lost = false;
    const questions: { text: string; options: string[] }[] = [];
    let answer: (value?: string) => void = () => {}, dismiss: () => void = () => {};
    const host = {
        plugin: { name: owner, root: '/plugins/' + owner },
        env: { get: async (name: string) => options.off && name === 'MCP_EVENTS_OFF' ? '1' : name === 'MCP_EVENTS_RUNTIME' ? options.namedRuntime : undefined },
        fs: {
            exists: async () => false,
            stat: async (path: string) => ({ kind: 'file', size: settings?.length ?? 0, realPath: path.replace('/hooks/..', '') }),
            list: async (path: string) => {
                const root = '/plugins/' + owner;
                if (path === root) return (options.duplicate ? ['custom', '.example'] : ['custom']).map(name => ({ name, kind: 'dir' }));
                if (path.endsWith('/hooks')) return [{ name: 'bundled.ts', kind: 'file' }];
                const entries = [{ name: 'hooks', kind: 'dir' }];
                if (settings !== undefined) entries.push({ name: 'bundle.json', kind: 'file' });
                return entries;
            },
            read: async (path: string) => {
                if (options.unreadable) throw new Error('EACCES');
                if (path.endsWith('/bundle.json') && settings !== undefined) return settings;
                throw new Error('ENOENT');
            }
        },
        store: {
            get: async (key: string) => options.read ? options.read() : store.get(key),
            delete: async (key: string) => store.delete(key),
            set: async (key: string, value: unknown) => {
                if (options.writeFails?.()) throw new Error('store unavailable');
                store.set(key, value);
            }
        },
        process: {
            run: async (args: string[], init?: {stdin?: string}) => {
                if (args[0] === 'uname') return { exitCode: 0, stdout: options.uname ?? 'Darwin arm64' };
                if (options.noRuntime && args.includes('--version')) return { exitCode: 1, stdout: '' };
                if (args.at(-1)?.endsWith('/dist/claims.js')) {
                    const { action } = JSON.parse(init!.stdin!);
                    allocations.push(action);
                    const members = [];
                    if ((action === 'start' || action === 'solo') && !holder) {
                        if (options.loseAllocation && !lost) {
                            lost = true;
                            return { exitCode: 1, stdout: '' };
                        }
                        holder = owner;
                        members.push({ name: owner, root: '/plugins/' + owner, data: '/plugin-data/' + owner });
                    } else if (action === 'release') holder = undefined;
                    return { exitCode: 0, stdout: JSON.stringify({ members, holder }) };
                }
                if (args[0] === '/bin/mkdir' && options.claimed) {
                    const key = args.at(-1)!;
                    const exists = options.claimed.has(key);
                    options.claimed.add(key);
                    return { exitCode: exists ? 1 : 0, stdout: '' };
                }
                if (args[0] === 'claude') {
                    const plugins = options.full ? [{ id: 'mcp-events@market', enabled: true }] : options.inventory ? [{ id: owner + '@local', enabled: true, installPath: '/plugins/' + owner }] : [];
                    return { exitCode: 0, stdout: JSON.stringify(plugins) };
                }
                return { exitCode: 0, stdout: 'v22.0.0' };
            },
            hookEnv: async () => ({ CLAUDE_PID: '123', CLAUDE_CODE_SESSION_ID: 'session', CLAUDE_PLUGIN_DATA: '/plugin-data/' + owner }),
            spawn: async function* ({ argv }: { argv: string[] }) {
                spawned.push(argv);
                yield { stream: 'stdout', text: '{"t":"ready","url":"http://localhost","token":"test"}\n' };
                await new Promise(() => {});
            }
        },
        http: { fetch: async (url: string) => { routes.push(new URL(url).pathname); return { ok: true, text: '{}' }; } },
        clock: { after: (_ms: number, fn: () => void) => setImmediate(fn) },
        ui: {
            ask: (text: string, spec: { options: string[] }) => {
                questions.push({ text, options: spec.options });
                return new Promise<string | undefined>((resolve, reject) => { answer = resolve; dismiss = () => reject(new Error('dismissed')); });
            }, log(text: string, { to }: { to: string }) { logs.push({ text, to }); }, toast(text: string) { notices.push(text); }
        },
        tool: { list: async () => options.native ? [{ name: 'McpEvents' }] : [], register: async ({ name, isDeferred }: { name: string; isDeferred?: boolean }) => {
            registered.push(name);
            visibility.set(name, isDeferred);
            return { tool: 'mcp__' + owner + '__' + name };
        } },
        command: {
            register: async ({ name }: { name: string }) => { commands.push(name); },
            run: async ({ command, args }: { command: string; args: string }) => {
                assert.equal(inCommand, false, 'Claude Code cannot run a second command inside a command hook');
                releases.push(command + ' ' + args);
                holder = undefined;
                return { text: 'Released.' };
            }
        }
    };
    return { host, logs, questions, registered, visibility, spawned, routes, commands, notices, releases, allocations,
        setInCommand(value: boolean) { inCommand = value; },
        answer: (value: string) => answer(value), dismiss: () => dismiss() };
}
