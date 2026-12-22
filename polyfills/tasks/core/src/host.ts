type Json = Record<string, unknown>;

export type ToolSpec = { name: string; title?: string; description: string; inputSchema: Json; annotations?: Json };
/** A tool's answer: text of this plugin's own, then content blocks a server sent (shown as data). */
export type ToolAnswer = {
    text: string; content?: Json[]; isError?: boolean;
    /** Called by the host adapter once it has handed the answer to a call that was not cancelled: what it reports needs no wake. */
    delivered?: () => void;
};
/** What the person did with a form, as the host reported it, or why nobody could be asked. */
export type FormAnswer = { action: 'accept' | 'decline' | 'cancel'; content?: Json } | { unavailable: string };
/** Puts a form to the person through the host. */
export type AskForm = (message: string, requestedSchema: Json, kind: 'start' | 'confirm' | 'input', originalSchema?: Json) => Promise<FormAnswer>;
/** Local handoff. No upstream task ID or transport credentials cross the host boundary. */
export type TaskOutput = { filesClaimed?: boolean; claimFiles: () => boolean; id?: string; server: string; tool: string; args: Json; appUri?: string; result: Json };
export type CallContext = { onResult?: (output: TaskOutput) => Promise<string | undefined>; ask: AskForm; meta: Json; /** The MCP revision used to express titled choices. */ revision: string; signal?: AbortSignal; toolAllowed?: (server: string, tool: string) => boolean };
