// Names used by the shared Skills app when the adapter supplies none of its own.
export const DEFAULT_IDENTITY = Object.freeze({
    pluginName: 'mcp-skills',
    serverTitle: 'MCP Skills (polyfill)',
    clientName: 'mcp-skills-codex',
    skillPrefix: 'mcp-skills',
    stubFolder: 'mcp-skills-served',
    stateFolder: 'mcp-skills',
    approvalsFile: 'approvals.json',
    serversFile: 'servers.json',
    settingsFile: 'settings.json',
    logFile: 'mcp-skills.log',
    listSkills: 'list_skills',
    loadSkill: 'load_skill',
    readSkillFile: 'read_skill_file',
    listSkillDirectory: 'list_skill_directory',
    serverDescription: "The MCP server that serves the skill, by its name in the user's Codex config."
});

export type Identity = { readonly [K in keyof typeof DEFAULT_IDENTITY]: string };

export function skillsOff(env: Readonly<Record<string, string | undefined>> = process.env): boolean {
    return env.MCP_SKILLS_DISABLED === '1' || env.MCP_SKILLS_OFF === '1';
}

/** A configured folder or file name stays directly inside the adapter's chosen parent. */
export function fileName(name: string): string {
    if (!name || name === '.' || name === '..' || /[/\\:\0]/.test(name)) throw new Error(`Expected a file or folder name, got ${JSON.stringify(name)}`);
    return name;
}
