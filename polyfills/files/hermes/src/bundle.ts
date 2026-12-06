// Each transfer uses the origin policy, limits and storage of the plugin that declared its server.
import { mergeServerTables } from '../../core/src/app.ts';
import type { Identity } from '../../core/src/identity.ts';
import type { ServerTable } from '../../../tasks/core/src/upstream.ts';

type Member = { owner: string; command: string; base: string; table: ServerTable; settings: NodeJS.ProcessEnv };
type Group = { command: string; leader: string; members: Member[] };

export function bundleRequest(params: Record<string, unknown>) {
    const group = params.config as Group;
    const args = params.args as Record<string, unknown>;
    const { table, sourceOf } = mergeServerTables(group.members);
    const owner = typeof args.server === 'string' ? sourceOf(args.server)?.owner : undefined;
    const member = group.members.find((m) => m.owner === (owner ?? group.leader));
    if (!member) throw new Error('Files group membership changed.');
    const command = '/' + group.command;
    const identity = {
        displayName: `Files for ${member.owner} (${command})`,
        logBaseName: member.command,
        stateBase: member.base,
        toolNames: { list: command + ' servers', describe: command + ' describe', call: command + ' call' }
    } satisfies Identity;
    const actions: Record<string, string> = {
        list_file_servers: identity.toolNames.list, describe_file_tool: identity.toolNames.describe,
        call_file_tool: identity.toolNames.call
    };
    return {
        ...params, tool: actions[String(params.tool)],
        config: { base: member.base, settings: member.settings, table, identity }
    };
}
