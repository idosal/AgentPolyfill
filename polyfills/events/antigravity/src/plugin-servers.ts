import { eventsFamily } from './events-family.ts';
import { enabledFullInstallation as enabledFull, installedPlugins as inventory } from './bundle-kit/inventory.ts';
export { manifestAt, type Installation, type Inventory } from './bundle-kit/inventory.ts';

type Table = Record<string, unknown>;
export const enabledFullInstallation = (root: string, switches: Table, workspace = false) =>
    enabledFull(root, switches, eventsFamily.full, workspace);
export const installedPlugins = (file: string, personal: Table, self: string, env: NodeJS.ProcessEnv) =>
    inventory(file, personal, self, env, eventsFamily.full);

/** Plugin server names include the declaring installation. */
export function pluginServers(file: string, personal: Table, self: string, env: NodeJS.ProcessEnv): Table {
    const found: Table = Object.create(null);
    for (const plugin of installedPlugins(file, personal, self, env)?.plugins ?? []) {
        if (plugin.name !== self) Object.assign(found, plugin.entries);
    }
    return found;
}
