// mcp-skills for OpenCode: a V2 server plugin.
//
// OpenCode loads it into its server, once per location (project folder). It
// connects to the MCP servers in OpenCode's configuration, keeps those that
// declare the Skills extension (SEP-2640), and adds each skill they serve to
// OpenCode's own skill list with `ctx.skill.transform`, as a short entry that
// holds no text of the skill's: the server's description, marked with the
// server, and how to load it. Loading goes through the plugin's `load_skill`
// tool, which puts it to OpenCode's permission rules (`ctx.permission.assert`)
// before anything of the skill is fetched; then the skill's text, checked
// against the server's digests, reaches the model as that server's content.
//
// Once a session has loaded a served skill, a read of another server's
// resource with OpenCode's own `read_mcp_resource` is put to OpenCode's rules
// too, naming both servers (SEP-2640's X8).

import { OpenCodeServers } from './config.ts';
import type { Context, Plugin } from './opencode.ts';
import { createRuntime, makeLog, stateDir } from './runtime.ts';
import { VERSION } from './version.ts';
import { NAMESPACE, NAMESPACE_DESCRIPTION, TOOLS } from './words.ts';

export { READ_RESOURCE_TOOL, LOADED_KEY, inSkill, oddPath, isResourceRead, stateDir } from './runtime.ts';

export async function setup(ctx: Context, env: NodeJS.ProcessEnv = process.env): Promise<() => Promise<void>> {
    const off = env.MCP_SKILLS_OFF === '1' || ctx.options?.off === true;
    const log = makeLog(stateDir(env));
    log(`mcp-skills ${VERSION} for OpenCode ${ctx.app?.version ?? '?'} started in ${ctx.location.directory}${off ? ' (turned off: doing nothing)' : ''}`);
    if (off) return async () => {};

    const runtime = await createRuntime(ctx, env, { log, askByDefault: ctx.options?.askByDefault });
    const servers = new OpenCodeServers(ctx);
    await ctx.tool.transform((editor) => {
        editor.namespace({ name: NAMESPACE, description: NAMESPACE_DESCRIPTION });
        for (const t of TOOLS)
            editor.add({
                name: t.name,
                description: t.description,
                input: t.input,
                options: { namespace: NAMESPACE, codemode: false },
                execute: async (input, call) => ({ content: await runtime.execute(t.name, input, call) })
            });
    });

    void servers.applied()
        .then(() => servers.table())
        .then(table => runtime.app.start(table))
        .catch(e => log(`the servers could not be looked at (${String(e)})`));
    return runtime.stop;
}

const plugin: Plugin = { id: 'mcp-skills', setup: (ctx) => setup(ctx) };
export default plugin;
