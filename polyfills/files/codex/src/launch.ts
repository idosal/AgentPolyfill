#!/usr/bin/env node
import { serveExcluded } from '../../../events/codex/src/bundle-kit/excluded.ts';
import { VERSION } from './version.ts';

if (!serveExcluded(import.meta.url, 'files', VERSION)) await import('./bundled.ts');

// Tasks imports this export only after verifying the paired helper's hash.
export async function pairedFiles(...args: Parameters<typeof import('./bundled.ts').pairedFiles>) {
    return (await import('./bundled.ts')).pairedFiles(...args);
}
