// Moved to ../core (polyfills/events/core), which the Codex form of this polyfill shares. Bundled into mod/dist/helper.js.
import { configureHost } from '../../core/src/host.ts';
import type { DeliveryMode } from '../../core/src/events-client.ts';
import { VERSION } from './version.ts';

export * from '../../core/src/events-client.ts';

// Claude can subscribe to mixed-mode events through push or poll.
export const webhookOnly = (modes: DeliveryMode[]) => modes.length > 0 && modes.every(mode => mode === 'webhook');

// The client names itself to every server as this mod, at this mod's version.
configureHost({ client: { name: 'mcp-events-plugin', version: VERSION } });
