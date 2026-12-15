#!/usr/bin/env node
import { serveExcluded } from '../../../events/codex/src/bundle-kit/excluded.ts';
import { VERSION } from './version.ts';

if (!serveExcluded(import.meta.url, 'skills', VERSION)) await import('./bundled.ts');
