import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'smol-toml';
import { createBundleKit, defineFamily, type BundleMember, type BundlePlan } from '../../../events/codex/src/bundle-kit/index.ts';
import { mergeServerTables } from '../../core/src/upstream.ts';
import { defaultManagedFiles, managedPolicy, parseServers } from './config.ts';
import { codexCommand, personalCopy, transportFor } from './plugin-inventory.ts';

export const kit = createBundleKit(defineFamily({
    id: 'skills', key: 'skills', label: 'Skills', full: 'mcp-skills',
    off: 'MCP_SKILLS_DISABLED', offAliases: ['MCP_SKILLS_OFF'], marker: 'mcp-skills-codex',
    askDefault: false, names: { choices: 'bundled-skills', claims: 'skills-claims' }
}), {
    findCodex(env) {
        const bin = codexCommand(env);
        return bin && { command: bin[0]!, args: bin.slice(1) };
    },
    // Local publishers inherit these host environment values from the serving process.
    launcherEnv: ['MCP_SKILLS_CONNECT_TIMEOUT_MS', 'USER', 'LOGNAME', 'SHELL', 'TERM', 'USERPROFILE', 'SYSTEMROOT', 'APPDATA',
        'COMSPEC', 'HOMEDRIVE', 'HOMEPATH', 'LOCALAPPDATA', 'PATHEXT', 'PROCESSOR_ARCHITECTURE',
        'PROGRAMDATA', 'PROGRAMFILES', 'PROGRAMFILES(X86)', 'PROGRAMW6432', 'SYSTEMDRIVE', 'TEMP', 'USERNAME', 'WINDIR'],
    directChoiceVersion: '0.1.10'
});

type Json = Record<string, unknown>;
const record = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

export function memberTables(home: string, env: NodeJS.ProcessEnv, plan: BundlePlan, members: BundleMember[]) {
    let personal: Json = {};
    let blocked = managedPolicy(defaultManagedFiles(env));
    try {
        const config = parse(readFileSync(join(home, 'config.toml'), 'utf8'));
        if (record(config.mcp_servers)) personal = config.mcp_servers;
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') blocked = 'unreadable Codex configuration';
    }
    return mergeServerTables(members.map(member => {
        const credentials = kit.memberEnvironment(env, plan.owner, member);
        const found = blocked ? {} : kit.pluginServers(home, env, personal, member, plan.rows, undefined, credentials);
        const entries = Object.fromEntries(Object.entries(found).filter(([name]) => {
            const declaration = member.servers[name];
            if (Object.hasOwn(Object.prototype, name) || !record(declaration)) return false;
            const expected = transportFor({ root: member.root, declaration }, credentials);
            return expected && !personalCopy(personal, expected, home);
        }));
        return { owner: member.name, table: parseServers(entries, member.root, credentials, entries) };
    }));
}
