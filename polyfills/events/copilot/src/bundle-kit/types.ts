import type { Family } from '../../../core/src/bundle/family.ts';
import type { Member } from './bundle.ts';
import type { CopilotUpstream, DiscoveryRpc } from './servers.ts';

type Json = Record<string, unknown>;
export type ToolResult = string | { textResultForLlm: string; resultType: 'success' | 'failure' };
export type Dispatch = (name: string, args: Json) => Promise<ToolResult>;
export type BundleTool = {
    name: string; description: string; parameters: Json; skipPermission?: boolean;
    handler: (args: Json) => Promise<ToolResult>;
};
export type BundleSession = {
    sessionId: string;
    on(type: string, handler: (event: { type: string; data?: Json; agentId?: unknown }) => void): () => void;
    log?(text: string): Promise<void>;
    capabilities?: { ui?: { elicitation?: boolean } };
    ui?: { select?: (message: string, options: string[]) => Promise<string | null> };
    rpc?: DiscoveryRpc;
};

export type OwnerScope = Member & {
    stateFolder: string;
    allowed(): Promise<boolean>;
    declaredServers(skipped?: Record<string, string>): Promise<Record<string, CopilotUpstream>>;
};

export type BundleOptions<S extends BundleSession = BundleSession> = {
    family: Family;
    /** import.meta.url of the installed bundle.mjs. */
    moduleUrl: string;
    joinSession(config: { tools?: BundleTool[]; hooks?: { onSessionStart?: () => Promise<{ additionalContext?: string }> } }): Promise<S>;
    questionDetail?(owner: string): string;
    /** Guidance the model gets at session start, for what a tool description alone does not change. */
    context?(leader: string, ownerNames: string[]): string;
    unavailable?(tool: string, reason: string): ToolResult | undefined;
    /** Override the Copilot home for owner service state only. */
    stateRoot?: string;
    tools(leader: string, ownerNames: string[], dispatch: Dispatch): BundleTool[];
    serve(context: {
        home: string; session: S; leader: string; owners: OwnerScope[];
        onStop(cleanup: () => Promise<void>): void;
    }): Promise<Dispatch>;
};
