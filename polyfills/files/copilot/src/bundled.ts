/// <reference path="../../../events/copilot/src/sdk.d.ts" />
import { joinSession } from '@github/copilot-sdk/extension';
import { createCopilotBundle } from '../../../events/copilot/src/bundle-kit/index.ts';
import { bundledTools, filesGuideline, serveFiles, type FilesSession } from './bundle-service.ts';
import { files } from './files-family.ts';

export const { run, inspect } = createCopilotBundle({
    family: files, moduleUrl: import.meta.url,
    joinSession: async config => await joinSession(config) as FilesSession,
    questionDetail: owner => `Copilot can then ask you to call tools on ${owner}'s servers and save the files they return.`,
    tools: bundledTools, serve: serveFiles, context: filesGuideline
});
