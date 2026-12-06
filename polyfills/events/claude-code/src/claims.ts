import { events, layout } from '../mod/hooks/family.js';
import { allocate } from './kit/claims.ts';

console.log(JSON.stringify(await allocate(events, layout)));
