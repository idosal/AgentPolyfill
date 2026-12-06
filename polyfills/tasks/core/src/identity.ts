export const PLUGIN = 'mcp-tasks';

export const DEFAULT_TOOL_NAMES = {
    list_task_servers: 'list_task_servers',
    start_task: 'start_task',
    get_task: 'get_task',
    get_task_result: 'get_task_result',
    provide_task_input: 'provide_task_input',
    cancel_task: 'cancel_task',
    list_tasks: 'list_tasks'
} as const;

export type ToolNames = Record<keyof typeof DEFAULT_TOOL_NAMES, string>;

export type Identity = {
    /** The name used in instructions, approvals, wake lines and outgoing request IDs. */
    displayName?: string;
    /** The names the host shows for the seven local Tasks tools. Omitted entries keep their local names. */
    toolNames?: Partial<ToolNames>;
    /** The host's state directory for this family group or, for a separate copy, this owner. Defaults to AppOptions.base. */
    storeBase?: string;
    /** The folder under the store base containing one directory per session. Defaults to threads. */
    sessionsFolder?: string;
    /** The file inside each session directory that holds its tasks and wakes. Defaults to tasks.json. */
    storeFile?: string;
};

export function toolNamesFor(identity?: Identity): ToolNames {
    const names: ToolNames = { ...DEFAULT_TOOL_NAMES };
    for (const key of Object.keys(names) as (keyof ToolNames)[]) {
        names[key] = identity?.toolNames?.[key] ?? names[key];
    }
    return names;
}
