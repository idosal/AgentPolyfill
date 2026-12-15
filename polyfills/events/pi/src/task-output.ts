export const progressEvent = 'agentpolyfill.pi.task-progress.v1';
export const viewEvent = 'agentpolyfill.pi.task-view.v1';
export const filesEvent = 'agentpolyfill.pi.task-files.v1';

// Only routing information goes on the shared bus. A matching adapter returns a
// local callback. Arguments, signed targets and results go directly to that callback.
export type Destination = {
    session: string; server: string; owner?: string;
    matches(config: unknown): boolean;
};
export type ViewOffer = Destination & {
    view?: (input: { task?: string; tool: string; uri: string; args: Record<string, unknown>; result: Record<string, unknown> }) => string | undefined;
};
export type FileOffer<Context> = Destination & {
    save?: (input: { tool: string; result: Record<string, unknown>; signal?: AbortSignal; context: Context; claim: () => boolean }) => Promise<string>;
};
export type Progress = {session: string; server: string; owner?: string; id: string; message?: string};
