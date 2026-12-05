#!/usr/bin/env node
// The bundle checks the installed plugins before loading the Events client.
import { fileURLToPath } from 'node:url';
import { codexHome } from './codex-config.ts';
import { serve } from './mcp-server.ts';
import { bundleOwner } from './plugin-inventory.ts';
import { VERSION } from './version.ts';

const bundled = process.argv[2] === '--bundled';
const owner = bundled ? bundleOwner(fileURLToPath(import.meta.url), codexHome(), process.env) : undefined;
if (bundled && !owner) {
    serve({
        name: 'bundled-events', title: 'Events', version: VERSION, instructions: '',
        tools: () => [], call: async () => ({ text: 'Events is inactive.', isError: true }),
        endAfterList: true, onClose: () => process.exit(0)
    });
} else {
    const { start } = await import('./runtime.ts');
    start(owner);
}
