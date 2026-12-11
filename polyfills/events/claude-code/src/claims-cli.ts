import { events } from '../mod/hooks/family.js';
import { claimsCli } from './kit/claims-cli.ts';

await claimsCli(events, () => import('./claims.ts'));
