import { join } from 'node:path';

export const PLUGIN = 'mcp-files';
export const DEFAULT_TOOL_NAMES = { list: 'list_file_servers', describe: 'describe_file_tool', call: 'call_file_tool' } as const;

export type Identity = {
    /** The name in instructions, questions and answers. */
    displayName?: string;
    /** The host folder for this copy's log and downloads. */
    stateBase?: string;
    /** The log file's base name, before .log. */
    logBaseName?: string;
    /** The downloads folder's name under stateBase. */
    downloadsFolder?: string;
    /** The file name used when a download has no usable name. */
    fallbackFileName?: string;
    /** The public names of the list, describe and call tools, including in instructions. */
    toolNames?: Partial<Record<keyof typeof DEFAULT_TOOL_NAMES, string>>;
    /** The URI shown in an embedded resource when its address must be hidden. */
    redactedResourceUri?: string;
};

/** A name under the state base is one path component on every host. */
export function pathComponent(name: string): string {
    if (!name || name === '.' || name === '..' || /[/\\:\0]/.test(name)) throw new Error('Expected a file or folder base name');
    return name;
}

export const downloadsIn = (base: string, folder = 'downloads'): string => join(base, pathComponent(folder));
