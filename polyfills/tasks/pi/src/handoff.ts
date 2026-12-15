// Pi events locate a receiver for this session and publisher. Results go directly
// to the matching handler, which must ask before opening a view or saving files.
import { targetSecrets } from '../../../files/core/src/download.ts';
import { isDeepStrictEqual } from 'node:util';
import type { ExtensionAPI, ExtensionContext, ExtensionToolContext } from '@earendil-works/pi-coding-agent';
import type { TaskOutput } from '../../core/src/host.ts';
import type { AppOptions } from '../../core/src/app.ts';
import type { UpstreamConfig } from '../../core/src/upstream.ts';
import { oneLine, Redactor, secrets } from '../../core/src/untrusted.ts';

import { progressEvent, viewEvent, filesEvent, type Destination, type FileOffer, type ViewOffer, type Progress } from '../../../events/pi/src/task-output.ts';

type Source = { name: string; owner?: string; config: UpstreamConfig };
type Route = (server: string) => Source | undefined;
export function progress(pi: ExtensionAPI, route: Route): AppOptions['onProgress'] {
    return (session, task) => {
        const source = route(task.server);
        if (!source) return;
        const event: Progress = {session, server:source.name, owner:source.owner, id:task.id,
            message:task.outcome === 'open' ? oneLine(secrets.scrub(task.statusMessage || task.status), 100) : undefined};
        pi.events.emit(progressEvent, event);
    };
}

function handlers(pi: ExtensionAPI, ctx: ExtensionContext, source: Source, signal?: AbortSignal) {
    const session = ctx.sessionManager.getSessionId();
    const destination: Destination = {
        session, server: source.name, owner: source.owner,
        matches: config => !signal?.aborted && session === ctx.sessionManager.getSessionId() &&
            isDeepStrictEqual(source.config, config)
    };
    const view: ViewOffer = {...destination};
    const files: FileOffer<ExtensionToolContext> = {...destination};
    if (ctx.mode === 'tui') pi.events.emit(viewEvent, view);
    pi.events.emit(filesEvent, files);
    return {view:view.view, save:files.save};
}

export function resultHandlers(pi: ExtensionAPI, ctx: ExtensionContext, route: Route): AppOptions['resultHandlers'] {
    return name => {
        const source = route(name);
        if (!ctx.hasUI || !source) return;
        try {
            const {view, save} = handlers(pi, ctx, source);
            return {apps:!!view, files:!!save};
        } catch { return; } // Optional extensions must never prevent a task connection.
    };
}

export function present(pi: ExtensionAPI, ctx: ExtensionToolContext, signal: AbortSignal | undefined, route: Route, targets: Redactor) {
    return async (output: TaskOutput) => {
        const source = route(output.server);
        if (!source) return;
        const notes: string[] = [];
        const { _meta, content, structuredContent } = output.result;
        const files = (_meta as Record<string, {downloads?: unknown}> | undefined)?.['io.modelcontextprotocol/files'];
        const result = {content, structuredContent};
        const hidden = targetSecrets(output.result, 'url' in source.config ? {mcpAddress:new URL(source.config.url)} : {});
        if (hidden) targets.add(...hidden);
        if (!ctx.hasUI || signal?.aborted) return;
        const {view, save} = handlers(pi, ctx, source, signal);
        if (hidden && output.appUri && view && !targets.holds(result) && !targets.holds(output.args) &&
            !secrets.holds(result) && !secrets.holds(output.args)) {
            const command = view({task:output.id, tool:output.tool, uri:output.appUri, args:output.args, result});
            if (command) notes.push('Open interactive result with ' + command + '.');
        }
        if (!output.filesClaimed && Array.isArray(files?.downloads) && files.downloads.length) {
            if (save) notes.push(await save({tool:output.tool, context:ctx, signal, claim:output.claimFiles,
                result:{_meta:{'io.modelcontextprotocol/files':files}}}));
            else notes.push('This result includes files. No matching Files adapter is active.');
        }
        return notes.join('\n') || undefined;
    };
}
