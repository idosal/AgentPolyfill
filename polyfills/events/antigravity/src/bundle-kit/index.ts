import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { choices, choice } from './choice.ts';
import { setChoice } from './choice-cli.ts';
import { bundleHook } from './hooks.ts';
import { hostProcess } from './host-process.ts';
import { start } from './server.ts';
import { discovery, type View } from './view.ts';
import type { Emit, HookInput, Host, Options, Service } from './types.ts';

export { defineFamily, type Family } from '../../../core/src/bundle/index.ts';
export type { View } from './view.ts';
export type { Call, Emit, Handler, HookInput, Host, Options, OwnerScope, Result, Service, Tool } from './types.ts';

function policy(options: Options, host: Host) {
    const { family, serverKey } = options;
    const enable = { name: 'enable', description: 'Show the ' + family.label + ' approval card for this plugin.',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false } };
    return {
        host, options, enable, names: [...options.tools.map(t => t.name), enable.name],
        ...choices(options, host), ...discovery(options, host),
        gateBase: (s: View) => join(s.base, 'gates', s.owner),
        serverName: (owner: string) => owner + '_' + serverKey,
        offer: (s: View, attended: boolean) => attended && s.self.ask && choice(s.base, s.owner) === 'unset'
    };
}
export type Policy = ReturnType<typeof policy>;

const emitJson: Emit = output => new Promise((resolve, reject) =>
    process.stdout.write(JSON.stringify(output) + '\n', error => error ? reject(error) : resolve()));

export function createBundleKit(options: Options, host: Host) {
    const kit = policy(options, host);
    const { family } = options;
    const change = (entry: string, argv: string[]) => setChoice(entry, argv, options, host, kit);
    const hook = (service: Service, view: View | undefined, mode: string, input: HookInput, attended: boolean, emit: Emit, reason?: string) =>
        bundleHook(kit, service, view, mode, input, attended, emit, reason);

    const isChoice = (entry: string, argv: string[]) => argv.includes('--choice') ||
        (!argv.includes(options.flag) && existsSync(join(dirname(entry), family.names.version)));

    return {
        inspect: kit.inspect, bundleView: kit.bundleView, copySettings: kit.copySettings, sharedClaims: kit.sharedClaims,
        choiceLocation: kit.choiceLocation, preference: kit.preference, question: kit.question,
        approve: kit.approve, appNotice: kit.appNotice, isChoice, setChoice: change, hook,
        hookGroup: (owner: string) => owner + '-' + family.id,
        async run(entry: string, argv: string[], service: Service, emit = emitJson) {
            if (isChoice(entry, argv)) return change(entry, argv);
            const parent = hostProcess();
            const forSurface = (app: boolean) => kit.inspect(entry, parent.attended || app, process.env, parent.pid);
            if (argv.includes('--hook')) {
                const input = await host.readHookInput() as HookInput;
                const { view, reasons } = forSurface(host.surfaceOf(input?.transcriptPath) === 'app');
                return hook(service, view, argv[argv.indexOf('--hook') + 1], input, parent.attended, emit, reasons[0]);
            }
            const appData = join(dirname(dirname(host.configPath())), 'antigravity', 'plugin_data');
            const reload = () => forSurface(!!process.env.PLUGIN_DATA && dirname(process.env.PLUGIN_DATA) === appData);
            kit.startup.begin();
            const { view, reasons } = reload();
            if (view) return start(kit, service, view, reload, parent.attended);
            host.serve({
                name: family.key, title: family.label, version: service.version, instructions: reasons.join('\n'), tools: () => [], endAfterList: true,
                call: async () => ({ text: reasons[0] ?? family.label + ' is unavailable.', isError: true }), onClose: () => process.exit(0)
            });
        }
    };
}
