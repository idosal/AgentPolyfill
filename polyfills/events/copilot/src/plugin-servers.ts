import { pluginDeclaration, resolvePluginEntry, type InstalledPlugin } from './bundle-kit/plugin-servers.ts';

export { checkLocalPaths, type InstalledPlugin } from './bundle-kit/plugin-servers.ts';

export function pluginEntry(name: string, owner: InstalledPlugin, home: string, env: NodeJS.ProcessEnv) {
    const found = pluginDeclaration(name, owner);
    if (found) return resolvePluginEntry(found, owner, home, env);
}
